"""Encoder alignment and budgeted inspection on synthetic experiment data."""

from functools import lru_cache

import numpy as np

from scipy.special import expit

SPACING = 2.4
DT = .5


def web_run(seed, variable):
    rng = np.random.default_rng(seed)
    t = np.arange(200)*DT
    speed = .20 + ((.095*np.sin(t/12)+.035*np.cos(t/4)) if variable else np.zeros_like(t))
    position = np.r_[0, np.cumsum((speed[1:]+speed[:-1])*DT/2)]
    encoder = np.round(position/.005)*.005
    centers = rng.uniform([2,6,10], [3,7,11])
    heights = rng.uniform(.65,1.55,3)
    widths = rng.uniform(.13,.28,3)

    def material(x):
        return np.sum(heights*np.exp(-.5*((x[:,None]-centers)/widths)**2),axis=1)

    upstream = material(position)+rng.normal(0,.045,len(t))
    downstream = material(position-SPACING)+rng.normal(0,.045,len(t))
    clock = np.interp(t-SPACING/.20,t,upstream,left=np.nan)
    aligned = np.interp(encoder-SPACING,encoder,upstream,left=np.nan)
    common = np.isfinite(aligned)&np.isfinite(clock)

    def error(y):
        return float(np.sqrt(np.mean((y[common]-downstream[common])**2)))

    upstream_times = np.interp(centers,position,t)
    actual_times = np.interp(centers+SPACING,position,t)
    encoder_times = np.interp(np.interp(upstream_times,t,encoder)+SPACING,encoder,t)
    return {"time":t.tolist(),"encoder":encoder.tolist(),"speed":speed.tolist(),
            "upstream":upstream.tolist(),"downstream":downstream.tolist(),
            "clock":[float(x) if np.isfinite(x) else None for x in clock],
            "aligned":[float(x) if np.isfinite(x) else None for x in aligned],
            "spacing":SPACING,"clock_rmse":error(clock),"encoder_rmse":error(aligned),
            "common_samples":int(common.sum()),
            "segments":[{"position":float(x),"upstream":float(u),"actual":float(a),
                         "clock":float(u+SPACING/.2),"encoder":float(e)}
                        for x,u,a,e in zip(centers,upstream_times,actual_times,encoder_times)]}


def lot(seed, size=240):
    rng = np.random.default_rng(seed)
    batch = np.repeat(np.arange(8),size//8)
    batch_shift = rng.normal(-.1,.65,8)
    batch_shift[seed%8] += 1.4
    severity = np.maximum(0,rng.normal(.3,.6,size)+batch_shift[batch])
    print_signal = severity+rng.normal(0,.7,size)
    lot_hint = np.array([print_signal[batch==j].mean() for j in range(8)])
    # Electrical performance can shift at batch level independently of optically visible process variation.
    electrical = np.maximum(0, severity+rng.normal(0,.65,8)[batch])
    voltages = np.linspace(0,.72,84)
    voc = .675-.026*electrical+rng.normal(0,.004,size)
    isc = 1.12-.085*electrical+rng.normal(0,.025,size)
    # A synthetic I–V curve yields an inspection label through its maximum power.
    current = isc[:,None]*np.clip(1-(voltages/np.maximum(voc[:,None],.3))**8,0,1)
    power = (current*voltages).max(axis=1)
    return batch, print_signal, lot_hint, power, voltages, current


POWER_LIMIT = .44


@lru_cache(maxsize=1)
def risk_prior():
    from sklearn.linear_model import LogisticRegression

    training = [lot(seed) for seed in range(50,90)]
    x = np.concatenate([np.column_stack((signal,hint[batch])) for batch,signal,hint,_,_,_ in training])
    y = np.concatenate([p<POWER_LIMIT for _,_,_,p,_,_ in training])
    return LogisticRegression().fit(x,y)


def inspection_run(seed, budget, include_units=True):
    batch, signal, lot_hint, power, _, _ = lot(seed)
    bad = power < POWER_LIMIT
    risk = risk_prior().predict_proba(np.column_stack((signal,lot_hint[batch])))[:,1]
    rng = np.random.default_rng(seed+191)
    random = rng.permutation(len(batch))[:budget]
    highest = np.argsort(-risk)[:budget]

    # Each batch has an unknown log-odds offset. Pay for a reading, then
    # update the corresponding offset distribution with the observed result.
    offsets = np.linspace(-4,4,33)
    weights = np.broadcast_to(np.exp(-.5*(offsets/1.30)**2),(8,len(offsets))).copy()
    weights /= weights.sum(axis=1,keepdims=True)
    risk_by_offset = expit(np.log(risk/(1-risk))[:,None]+offsets)
    selected = []
    available = np.ones(len(batch),dtype=bool)
    for _ in range(budget):
        expected = np.sum(risk_by_offset*weights[batch],axis=1)
        spread = np.sqrt(np.sum((risk_by_offset-expected[:,None])**2*weights[batch],axis=1))
        unit = int(np.argmax(np.where(available,expected+.45*spread,-np.inf)))
        selected.append(unit)
        available[unit] = False
        group = batch[unit]
        likelihood = risk_by_offset[unit] if bad[unit] else 1-risk_by_offset[unit]
        weights[group] *= likelihood
        weights[group] /= weights[group].sum()

    def metrics(name, indices):
        found = int(bad[indices].sum())
        return {"policy":name,"tested":len(indices),"found":found,"missed":int(bad.sum())-found,
                "indices":list(map(int,indices)) if include_units else []}

    return {"limit":POWER_LIMIT,"size":len(batch),"total_bad":int(bad.sum()),
            "policies":[metrics("Random",random),metrics("Highest risk",highest),
                        metrics("Batch-aware adaptive",selected)],
            "units":[{"index":i,"batch":int(j)+1,"risk":float(r)} for i,(j,r) in enumerate(zip(batch,risk))]
            if include_units else [],
            "tested_power":{str(i):float(power[i]) for i in set(random)|set(highest)|set(selected)} if include_units else {}}


@lru_cache(maxsize=8)
def inspection_benchmark(budget):
    runs = [inspection_run(seed,budget,False) for seed in range(1000,1040)]
    return {"lots":len(runs),"budget":budget,"total_bad":sum(r["total_bad"] for r in runs),
            "policies":[{"policy":p["policy"],"tested":len(runs)*budget,
                         "found":sum(r["policies"][i]["found"] for r in runs)}
                        for i,p in enumerate(runs[0]["policies"])]}


def inspected_curve(seed, budget, policy, unit):
    result = inspection_run(seed,budget)
    if unit not in result["policies"][policy]["indices"]:
        return None
    _, _, _, _, voltage, current = lot(seed)
    amperes = current[unit]
    power = voltage*amperes
    peak = int(np.argmax(power))
    return {"voltage":voltage.tolist(), "current":amperes.tolist(),
            "vmp":float(voltage[peak]),"imp":float(amperes[peak]),"pmax":float(power[peak])}
