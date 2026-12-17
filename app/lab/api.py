"""Lab routes. Diagnostic observations and simulator ground truth stay separate."""

from collections import OrderedDict
from dataclasses import dataclass
from threading import Lock
from typing import Literal
from uuid import UUID, uuid4

from secrets import randbelow

from fastapi import APIRouter, HTTPException, Query

from . import experiments, thermal

router = APIRouter(prefix="/api/lab", tags=["diagnostics lab"])
lock = Lock()


@dataclass
class Trial:
    run: thermal.Run
    check: str | None = None
    revealed: bool = False


sessions: OrderedDict[UUID, Trial] = OrderedDict()


def serialize(token, trial):
    run = trial.run
    expected = thermal.nominal_trace(run)
    diagnosis = thermal.diagnose(run,trial.check)
    return {
        "id":str(token),"step_seconds":thermal.DT,"units":{"temperature":"°C","power":"W"},
        "trace":{"primary":run.primary.tolist(),"expected":expected.tolist(),
                 "residual":(run.primary-expected).tolist(),"command":run.command.tolist()},
        "alarm":thermal.first_alarm(thermal.rolling_score(run.primary-expected)>thermal.limits()[1]),
        "diagnosis":diagnosis,"used":trial.check,
        "truth":{"case":run.case,"onset":run.onset} if trial.revealed else None,
    }


def remember(run):
    token=uuid4()
    trial=Trial(run)
    sessions[token]=trial
    if len(sessions)>128:
        sessions.popitem(last=False)
    return token,trial


def lookup(token):
    try:
        sessions.move_to_end(token)
    except KeyError as exc:
        raise HTTPException(404,"This run expired. Start another blind run.") from exc
    return sessions[token]


@router.post("/thermal")
def create_trial(mode: Literal["pair","blind"]="pair"):
    seed=randbelow(2**30)
    if mode=="pair":
        labels=[thermal.BIAS,thermal.HEAT]
        if seed%2:
            labels.reverse()
    else:
        labels=[[thermal.NORMAL,thermal.COMMAND,thermal.BIAS,thermal.HEAT,thermal.UNKNOWN][seed%5]]
    runs=[thermal.generate(label,seed,matched=mode=="pair") for label in labels]
    with lock:
        saved=[remember(run) for run in runs]
    return [serialize(*item) for item in saved]


@router.post("/thermal/{token}/check")
def request_check(token: UUID, check: Literal["Reference probe","Power meter"]):
    with lock:
        trial=lookup(token)
        if trial.revealed or (trial.check is not None and trial.check!=check):
            raise HTTPException(409,"This run has no unused measurement budget.")
        trial.check=check
        return serialize(token,trial)


@router.post("/thermal/{token}/reveal")
def reveal(token: UUID):
    with lock:
        trial=lookup(token)
        trial.revealed=True
        return serialize(token,trial)


@router.get("/thermal/benchmark")
def thermal_benchmark():
    model=thermal.fitted_model()
    return {"rows":thermal.benchmark(),"tau":model.tau,"gain":model.gain,
            "decay":model.decay,"residual_limit":float(thermal.limits()[1])}


@router.get("/web")
def trace_web(seed: int=Query(16, ge=0, le=100000), variable: bool=True):
    return experiments.web_run(seed,variable)


@router.get("/inspection")
def compare_inspection(seed: int=Query(105, ge=0, le=100000), budget: int=Query(24, ge=8, le=72)):
    return {"example":experiments.inspection_run(seed,budget),"benchmark":experiments.inspection_benchmark(budget)}


@router.get("/inspection/curve")
def view_curve(seed: int=Query(ge=0, le=100000), budget: int=Query(ge=8, le=72),
               policy: int=Query(ge=0, le=2), unit: int=Query(ge=0, le=239)):
    curve=experiments.inspected_curve(seed,budget,policy,unit)
    if curve is None:
        raise HTTPException(409,"This unit was not selected for testing by this policy.")
    return curve
