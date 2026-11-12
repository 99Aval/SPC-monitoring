"""Unit checks for the SPC math. Run with `pytest` inside the container."""

import math

import pytest

from app import spc


def test_xbar_r_known_values():
    result = spc.xbar_r([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], subgroup=5)
    assert [p["value"] for p in result["xbar"]["points"]] == [3.0, 8.0]
    assert [p["value"] for p in result["r"]["points"]] == [4.0, 4.0]
    assert result["xbar"]["center"] == 5.5
    assert result["r"]["center"] == 4.0
    assert math.isclose(result["xbar"]["ucl"], 5.5 + 0.577 * 4, abs_tol=1e-3)
    assert math.isclose(result["xbar"]["lcl"], 5.5 - 0.577 * 4, abs_tol=1e-3)


def test_xbar_r_flags_out_of_control_group():
    baseline = [10, 11, 9, 10, 10]
    shifted = [13, 14, 12, 13, 13]
    result = spc.xbar_r(baseline * 4 + shifted, subgroup=5)
    assert result["xbar"]["points"][-1]["ooc"] is True
    assert result["xbar"]["points"][0]["ooc"] is False


def test_s_chart_known_values():
    result = spc.s_chart([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], subgroup=5)
    s = math.sqrt(2.5)
    assert [p["value"] for p in result["points"]] == [round(s, 4), round(s, 4)]
    assert result["center"] == round(s, 4)
    assert result["lcl"] == 0.0
    assert math.isclose(result["ucl"], 2.089 * s, abs_tol=1e-3)


def test_s_chart_flags_wider_subgroup():
    baseline = [9.9, 10, 10.1, 10, 10]
    wide = [5, 10, 15, 10, 10]
    result = spc.s_chart(baseline * 4 + wide, subgroup=5)
    assert result["points"][-1]["ooc"] is True
    assert result["points"][0]["ooc"] is False


def test_individuals_limits():
    result = spc.individuals([1.0, 2.0, 3.0])
    chart = result["individuals"]
    assert chart["center"] == 2.0
    sigma = 1.0 / 1.128
    assert math.isclose(chart["ucl"], 2.0 + 3 * sigma, abs_tol=1e-3)
    assert math.isclose(chart["lcl"], 2.0 - 3 * sigma, abs_tol=1e-3)
    assert [p["value"] for p in result["moving_range"]["points"]] == [1.0, 1.0]


def test_ewma_first_point_and_limits():
    values = [10, 12, 11, 13, 12, 14]
    result = spc.ewma(values, lam=0.2)
    mean = sum(values) / len(values)
    assert math.isclose(result["points"][0]["value"], 0.2 * 10 + 0.8 * mean, abs_tol=1e-3)
    assert result["points"][-1]["ucl"] > result["center"]


def test_cusum_accumulates_on_shift():
    values = [10] * 20 + [20] * 10
    result = spc.cusum(values, k=0.5, h=5)
    assert result["points"][-1]["cplus"] > 0
    assert result["points"][-1]["ooc"] is True


def test_p_chart_clamps_and_flags():
    flags = [0, 1] * 50  # balanced bins, so the process stays in control
    result = spc.p_chart(flags, bin_size=10)
    assert result["total_defects"] == 50
    assert result["center"] == 0.5
    assert len(result["points"]) == 10
    for point in result["points"]:
        assert 0 <= point["lcl"] <= point["ucl"] <= 1
        assert point["ooc"] is False


def test_p_chart_detects_spike():
    flags = [0] * 90 + [1] * 10
    result = spc.p_chart(flags, bin_size=10)
    assert result["points"][-1]["ooc"] is True


def test_trend_forecast_perfect_line():
    values = [2 * x + 1 for x in range(10)]
    result = spc.trend_forecast(values, horizon=3)
    assert math.isclose(result["slope"], 2.0, abs_tol=1e-6)
    assert [p["value"] for p in result["forecast"]] == [21.0, 23.0, 25.0]


def test_invalid_subgroup_rejected():
    with pytest.raises(ValueError):
        spc.xbar_r([1, 2, 3], subgroup=11)


def test_autocorrelated_signal_uses_overall_sigma():
    import math
    from app import spc
    values = [math.sin(i / 200) for i in range(2000)]  # smooth drift, tiny moving ranges
    chart = spc.individuals(values)["individuals"]
    assert chart["sigma_method"] == "overall"
    ooc = sum(p["ooc"] for p in chart["points"])
    assert ooc < len(values) * 0.05
