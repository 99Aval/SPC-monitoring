"""Thermal system identification and blind fault isolation."""

from dataclasses import dataclass
from functools import lru_cache

import numpy as np
from scipy.special import logsumexp

AMBIENT = 22.0
DT = 0.5
N = 96
ONSET = 36
COMMAND = "Planned setpoint change"
NORMAL = "Normal"
BIAS = "Sensor bias"
HEAT = "Unexpected heating"
UNKNOWN = "Unmodeled disturbance"
INCONCLUSIVE = "Inconclusive"
PROBE = "Reference probe"
POWER = "Power meter"
CHECKS = {PROBE: {"noise": 0.28, "cost": 2, "unit": "°C"},
          POWER: {"noise": 0.55, "cost": 1, "unit": "W"}}


def plant(power, ambient, decay, gain, noise=None):
    state = np.empty(len(power))
    state[0] = ambient[0] + gain * power[0] / (1 - decay)
    for t in range(1, len(power)):
        state[t] = decay * state[t-1] + (1-decay) * ambient[t-1] + gain * power[t-1]
        if noise is not None:
            state[t] += noise[t]
    return state


@dataclass(frozen=True)
class Model:
    decay: float
    gain: float
    noise: float

    def predict(self, power, ambient):
        return plant(power, ambient, self.decay, self.gain)

    @property
    def tau(self):
        return -DT / np.log(self.decay)


@lru_cache(maxsize=1)
def fitted_model():
    rng = np.random.default_rng(803)
    design, target, errors = [], [], []
    for _ in range(24):
        u = np.repeat(rng.uniform(28, 55, 6), 20)
        ambient = np.full(len(u), rng.uniform(20, 24))
        x = plant(u, ambient, 0.925, 0.066, rng.normal(0, .025, len(u)))
        y = x + rng.normal(0, .18, len(u))
        design.extend(np.column_stack((y[:-1]-ambient[:-1], u[:-1])))
        target.extend(y[1:]-ambient[:-1])
    a, b = np.linalg.lstsq(design, target, rcond=None)[0]
    for _ in range(20):
        u = np.full(N, rng.uniform(33, 48))
        ambient = np.full(N, rng.uniform(20, 24))
        x = plant(u, ambient, .925, .066, rng.normal(0, .022, N))
        errors.extend(x + rng.normal(0, .18, N) - plant(u, ambient, a, b))
    return Model(float(a), float(b), float(max(.20, np.std(errors))))


@dataclass(frozen=True)
class Run:
    case: str
    primary: np.ndarray
    command: np.ndarray
    ambient: np.ndarray
    reference: float
    power: float
    onset: int
    probe_noise: float


def generate(case, seed, matched=False):
    rng = np.random.default_rng(seed)
    onset = ONSET if matched else int(rng.integers(28, 49))
    base = float(rng.uniform(35, 45))
    amplitude = float(rng.uniform(2.7, 7))
    command = np.full(N, base)
    ambient = np.full(N, rng.uniform(20, 24))
    ambient += rng.uniform(-.003, .003) * np.arange(N)
    if case == COMMAND:
        command[onset:] += amplitude / .88
    decay, gain = (0.925, 0.066) if matched else (rng.uniform(.902,.947), 0.0)
    gain = gain or (1-decay)*rng.uniform(.86, .90)
    clean = plant(command, ambient, decay, gain, rng.normal(0, .027, N))
    age = np.maximum(0, np.arange(N)-onset)
    # Fault challenges vary in onset, amplitude and shape outside the fitted observer family.
    rise = amplitude * (1-np.exp(-age / rng.uniform(5, 15)))
    rise *= 1 + (0 if matched else rng.uniform(0, .08)) * np.sin(age / 7)
    reference = clean + (rise if case == HEAT else 0)
    probe_noise = .28 if matched or seed % 4 else 3.2
    primary = clean + (rise if case in (HEAT, BIAS) else 0)
    if case == UNKNOWN:
        primary = clean + (age > 0) * (2.6*np.sin(age*.92) + 1.3)
    primary = primary + rng.normal(0, .18, N)
    # Loss of cooling can raise temperature without a change at the power meter.
    added_power = amplitude / .88 if case == HEAT and seed % 3 else 0
    return Run(case, primary, command, ambient,
               float(reference[-1]+rng.normal(0,probe_noise)),
               float(command[-1]+added_power+rng.normal(0,.55)), onset, probe_noise)


def nominal_trace(run):
    raw = fitted_model().predict(run.command, run.ambient)
    # Condition on a shared, observed initial steady period.
    return raw + np.mean(run.primary[:12] - raw[:12])


def rolling_score(residual):
    energy = np.convolve(residual**2, np.ones(8)/8, mode="valid")
    return np.r_[np.zeros(7), np.sqrt(energy)]


def raw_ewma(run, base):
    level = base
    values = []
    for temperature in run.primary:
        level = .2*temperature + .8*level
        values.append(abs(level-base))
    return np.asarray(values)


@lru_cache(maxsize=1)
def limits():
    peaks = []
    for seed in range(100, 260):
        run = generate(COMMAND if seed % 2 else NORMAL, seed)
        reference = nominal_trace(run)
        base = run.primary[:12].mean()
        peaks.append([np.max(np.abs(run.primary[12:]-base)),
                      rolling_score(run.primary-reference)[12:].max(),
                      raw_ewma(run,base)[12:].max()])
    raw_limit, observer_limit, ewma_limit = np.quantile(peaks, .95, axis=0, method="higher")
    forecast_peaks = []
    for seed in range(100,260):
        run = generate(COMMAND if seed % 2 else NORMAL,seed)
        base = run.primary[:12].mean()
        forecast_peaks.append(np.max(raw_forecast_crossings(run.primary,base-raw_limit,base+raw_limit)[12:]))
    return raw_limit, observer_limit, np.quantile(forecast_peaks,.95,method="higher"), ewma_limit


def fault_candidates(run):
    """Fit a bank of persistent fault signatures using only the observed prefix."""
    nominal = nominal_trace(run)
    residual = run.primary-nominal
    t = np.arange(len(residual))
    age = np.maximum(0, t[None,:]-np.arange(22, 61)[:,None])
    shapes = (1-np.exp(-age[:,None,:] / np.array([5,10,16])[None,:,None])).reshape(-1,len(t))
    gram = np.sum(shapes**2, axis=1)
    amplitude = np.clip(shapes @ residual / np.maximum(gram,1e-9), 0, 14)
    errors = residual - shapes*amplitude[:,None]
    best = int(np.argmin(np.sum(errors**2,axis=1)))
    shift = float(shapes[best,-1]*amplitude[best])
    baseline_rms = float(np.sqrt(np.mean(residual[-44:]**2)))
    fault_rms = float(np.sqrt(np.mean(errors[best,-44:]**2)))
    scale = max(.45, fitted_model().noise)
    thermal_log = -0.5*12*(fault_rms/scale)**2 - 2.5
    ordinary_log = -0.5*12*(baseline_rms/scale)**2
    ordinary = COMMAND if np.ptp(run.command)>0.1 else NORMAL
    names = [ordinary, BIAS, HEAT]
    temperature = float(nominal[-1])
    command = float(run.command[-1])
    # Densities for the optional measurements under each hypothesis.
    components = {
        PROBE: [[temperature], [temperature], [temperature+shift]],
        POWER: [[command], [command], [command, command+shift/.88]],
    }
    return names, np.array([ordinary_log, thermal_log, thermal_log]), components, fault_rms, baseline_rms


def density(samples, components, scale):
    return np.column_stack([
        np.mean(np.exp(-.5*((samples[:,None]-np.array(means))/scale)**2), axis=1)
        / (scale*np.sqrt(2*np.pi)) for means in components
    ])


def entropy(p):
    return -np.sum(p * np.log2(np.maximum(p, 1e-100)), axis=-1)


def information_gain(prior, components, scale):
    means = [x for c in components for x in c]
    x = np.linspace(min(means)-7*scale,max(means)+7*scale,241)
    likelihood = density(x,components,scale)
    joint = likelihood*prior
    mass = joint.sum(axis=1)
    posterior = joint/np.maximum(mass[:,None],1e-100)
    return max(0.,float(entropy(prior)-np.trapezoid(mass*entropy(posterior),x)))


def diagnose(run, check=None):
    names, weights, components, fault_rms, baseline_rms = fault_candidates(run)
    prior = np.exp(weights-logsumexp(weights))
    checks = []
    for name, spec in CHECKS.items():
        noise = run.probe_noise if name == PROBE else spec["noise"]
        scale = float(np.hypot(noise, .35 if name == PROBE else .25))
        bits = information_gain(prior, components[name], scale)
        checks.append({"name":name, **spec, "noise":noise, "bits":bits, "value":bits/spec["cost"]})
    checks.sort(key=lambda c: c["value"], reverse=True)
    outside_bank = min(fault_rms, baseline_rms) > 1.22
    reading = None
    if check is not None:
        reading = run.reference if check == PROBE else run.power
        noise = run.probe_noise if check == PROBE else CHECKS[check]["noise"]
        scale = float(np.hypot(noise, .35 if check == PROBE else .25))
        likelihood = density(np.array([reading]), components[check], scale)[0]
        if likelihood.max() < .004:
            outside_bank = True
        weights = weights + np.log(np.maximum(likelihood,1e-100))
    posterior = np.exp(weights-logsumexp(weights))
    best = int(np.argmax(posterior))
    decision = names[best] if posterior[best] >= .8 and not outside_bank else INCONCLUSIVE
    return {
        "decision":decision, "checks":checks, "reading":reading, "outside_bank":outside_bank,
        "recommended":checks[0]["name"] if checks[0]["bits"] >= .02 and not outside_bank else None,
        "hypotheses":[{"name":name, "weight":float(p)} for name,p in zip(names,posterior)],
        "best_residual":min(fault_rms,baseline_rms),
    }


def raw_forecast_crossings(y, lower, upper):
    """Linear local trend baseline with the dashboard's sustained-crossing rule."""
    results = np.zeros(len(y))
    t = np.arange(12)
    margin = (upper-lower)/12
    for i in range(11,len(y)):
        if lower <= y[i] <= upper:
            a,b = np.polyfit(t,y[i-11:i+1],1)
            first,last = b+a*np.array([28,31])
            results[i] = max(min(first,last)-upper-margin, lower-margin-max(first,last),0)
    return results


def first_alarm(mask, start=12):
    hits = np.flatnonzero(mask[start:])
    return start+int(hits[0]) if hits.size else None


@lru_cache(maxsize=1)
def benchmark():
    raw_limit, observer_limit, forecast_limit, ewma_limit = limits()
    rows = []
    for policy in ("Raw Individuals", "Raw EWMA", "Raw forecast", "Passive observer", "Fixed power meter", "Fixed reference probe", "Adaptive measurement"):
        false = premature = caught = correct = known = abstain = unknown = queries = total_cost = probe_uses = power_uses = 0
        delays = []
        for idx,seed in enumerate(range(2000,2100)):
            case = (NORMAL,COMMAND,BIAS,HEAT,UNKNOWN)[idx%5]
            run = generate(case,seed)
            fault = case in (BIAS,HEAT,UNKNOWN)
            base = run.primary[:12].mean()
            if policy == "Raw Individuals":
                signal = np.abs(run.primary-base)>raw_limit
            elif policy == "Raw EWMA":
                signal = raw_ewma(run,base)>ewma_limit
            elif policy == "Raw forecast":
                signal = raw_forecast_crossings(run.primary,base-raw_limit,base+raw_limit)>forecast_limit
            else:
                signal = rolling_score(run.primary-nominal_trace(run))>observer_limit
            alarm = first_alarm(signal)
            false += int(alarm is not None and not fault)
            premature += int(alarm is not None and fault and alarm < run.onset)
            detection = first_alarm(signal,run.onset) if fault else None
            if detection is not None:
                caught += 1
                delays.append((detection-run.onset)*DT)
            if policy.startswith("Raw"):
                continue
            read = diagnose(run)
            check = None
            if alarm is not None and read["decision"] == INCONCLUSIVE and read["recommended"]:
                if policy == "Fixed power meter":
                    check = POWER
                elif policy == "Fixed reference probe":
                    check = PROBE
                elif policy == "Adaptive measurement":
                    check = read["recommended"]
            if check:
                queries += 1
                probe_uses += check == PROBE
                power_uses += check == POWER
                total_cost += CHECKS[check]["cost"]
                read = diagnose(run,check)
            decision = read["decision"]
            if case in (BIAS,HEAT):
                known += 1
                correct += decision == case
                abstain += decision == INCONCLUSIVE
            unknown += case == UNKNOWN and decision == INCONCLUSIVE
        rows.append({"policy":policy, "nominal_runs":40, "fault_runs":60, "false_alarms":false,"early_alarms":premature,
                     "detected":caught,"median_delay":float(np.median(delays)) if delays else None,
                     "correct":correct if known else None,"known":known or None,
                     "abstained":abstain if known else None,"unknown_rejected":unknown if known else None,
                     "checks":queries,"probe_uses":probe_uses,"power_uses":power_uses,"cost":total_cost})
    return rows
