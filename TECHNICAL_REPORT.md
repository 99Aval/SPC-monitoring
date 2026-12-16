# SolarSPC-ML technical report

SolarSPC-ML is a university demonstration of statistical process control and short-horizon forecasting. It displays eight SPC charts, a 20-record signal forecast, a process health index and an outcome-risk panel. The cell line uses the semiconductor CSV's defect flag. Roll-to-roll uses the printed-PV dataset's outlier flag as a quality proxy. Control limits estimate statistical variation. Engineering specification limits and actual inspection outcomes require separate evidence.

## Data path and live service

The Next.js dashboard fetches stored analyses from `GET /api/datasets/{id}/analyze`. The server sorts cell data by timestamp and uses printed-PV file order. The cell tool selection filters rows before taking the requested trailing window. The analysis uses rows with the selected measurement and outcome both present. It requires at least 30 rows. Subgroup sizes are integers from 2 to 10. The outcome is binary and a positive numeric flag counts as 1.

Live mode polls `POST /api/datasets/{id}/live` about one second after each completed response, passing a browser-generated UUID and the same filters. FastAPI generates missing records from elapsed monotonic time at two records per second. Each browser, line and tool combination has a separate in-memory stream with 600 synthetic warm-up records and up to 20,000 retained records. The cache holds 12 combinations in a single worker. Each response uses one snapshot for charts, risk and summary. Source files are read-only. The **Updated** time is the browser's receipt time. Cell time-range labels come from source or simulated timestamps. Charts plot record, subgroup or bin position on their horizontal axes.

For each input variable the simulator estimates the source mean μ and population standard deviation σ. It samples complete source rows with replacement. For each selected value x and independent standard-normal draws ε it uses the following calculation.

```text
u[t] = 0.995 · (x[t] − μ)/σ + 0.1 · ε[t]
a[t] = ρ a[t−1] + √(1 − ρ²) · u[t]
measurement[t] = μ + σ · a[t]
```

The line persistence ρ is 0 for cells and 0.96 for printed PV. For an effectively constant feature, the scale is max(0.001|μ|, 10⁻⁶) and an independent standard-normal draw replaces the standardized source term. Particle counts are clipped at zero and rounded. Ordinary outcome flags come from the resampled rows.

**Simulate anomaly** schedules one event on the selected stream. At age a records after injection it adds 6σ × clip(min(a/32, (72−a)/20), 0, 1) to the chosen measurement. The shift ramps up for 32 records, holds through record 52 and returns to zero at 72. It forces positive outcomes from age 26 through 56 inclusive. The excursion lasts 36 seconds at the demo rate. Selecting another chart parameter leaves the underlying outcome schedule for that stream intact.

## SPC mathematics

Let x₁…xₙ be the usable values, μ = Σxᵢ/N and s = √[Σ(xᵢ−μ)²/(N−1)]. A point is outside the limits when it is strictly below LCL or above UCL. Limits are estimated from the displayed window and can move during a shift. Unless otherwise stated, SPC tests use unrounded values before serialization. A value very close to a limit may look equal at the displayed precision.

The code estimates lag-one autocorrelation as ρ₁ = Σᵢ₌₂ᴺ(xᵢ−μ)(xᵢ₋₁−μ) / Σᵢ₌₁ᴺ(xᵢ−μ)². It returns zero for a constant series or fewer than three values.

| Chart | Plotted point and centre | Control limits |
| --- | --- | --- |
| Individuals | xᵢ and μ | μ ± 3σ̂, where σ̂ = MR̄/1.128. For ρ₁ > 0.8, use the overall sample s. |
| Moving Range | MRᵢ = abs(xᵢ−xᵢ₋₁), starting with the second observation. Centre is mean MR̄. | LCL = 0 and UCL = 3.267 MR̄. |
| Subgroup mean X̄ | Group mean mⱼ = Σx/m. Centre X̿ is the mean of group means. | X̿ ± A₂R̄. For ρ₁ > 0.8, use X̿ ± 3s√(c/m), where c = 1 + 2Σₖ₌₁ᵐ⁻¹(1−k/m)ρ₁ᵏ is the AR(1) variance factor for a mean of m consecutive readings. Windows under 100 readings use c = 1. |
| Subgroup range R | Rⱼ = max(x)−min(x) within group j. Centre R̄ is the mean of those ranges. | LCL = D₃R̄ and UCL = D₄R̄. |
| Subgroup standard deviation S | Sⱼ = √[Σ(x−mⱼ)²/(m−1)]. Centre S̄ is the mean of the group standard deviations. | LCL = B₃S̄ and UCL = B₄S̄. |
| EWMA | E₀ = μ and Eᵢ = 0.2 xᵢ + 0.8 Eᵢ₋₁. Centre is μ. | μ ± 3s√[f(0.2/1.8)(1−0.8²ⁱ)], where f = 1 for ρ₁ ≤ 0.8 or fewer than 100 readings and f = (1+0.8ρ₁)/(1−0.8ρ₁) otherwise, the asymptotic AR(1) inflation of EWMA variance. |
| CUSUM | zᵢ = (xᵢ−μ)/s′, using 1 for s if it is zero. s′ = s for ρ₁ ≤ 0.8 or fewer than 100 readings and s′ = s√[(1+ρ₁)/(1−ρ₁)], the AR(1) long-run standard deviation, otherwise. Initialize C⁺ and C⁻ at 0. Each step updates C⁺ = max(0, previous C⁺+zᵢ−0.5) and C⁻ = max(0, previous C⁻−zᵢ−0.5). Plot C⁺ above zero and −C⁻ below it. | Signal when either nonnegative accumulator exceeds h = 5. Plot thresholds +5 and −5. |
| p chart | Bin fraction pⱼ = dⱼ/nⱼ. Centre p̄ = Σdⱼ/Σnⱼ. Axes and alerts show percentages. CSV uses fractions. | p̄ ± 3√[p̄(1−p̄)/nⱼ], clipped to [0,1]. |

The three subgroup charts use non-overlapping groups of size m and drop an incomplete final subgroup. The p chart includes a partial final bin and uses its actual size in its limits. Stored bin sizes are 200 for cells and 500 for printed PV. Both live lines use 25. If every flag is zero or every flag is one, the p limits coincide with the centre.

| m | A₂ | D₃ | D₄ | B₃ | B₄ |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 2 | 1.880 | 0 | 3.267 | 0 | 3.267 |
| 3 | 1.023 | 0 | 2.574 | 0 | 2.568 |
| 4 | 0.729 | 0 | 2.282 | 0 | 2.266 |
| 5 | 0.577 | 0 | 2.114 | 0 | 2.089 |
| 6 | 0.483 | 0 | 2.004 | 0.030 | 1.970 |
| 7 | 0.419 | 0.076 | 1.924 | 0.118 | 1.882 |
| 8 | 0.373 | 0.136 | 1.864 | 0.185 | 1.815 |
| 9 | 0.337 | 0.184 | 1.816 | 0.239 | 1.761 |
| 10 | 0.308 | 0.223 | 1.777 | 0.284 | 1.716 |

The overall-sigma limits are demo heuristics for highly autocorrelated inputs. They do not correct false-alarm probabilities for serial dependence. R and S retain their usual formulas regardless of that fallback.

## Trend, forecast and alerts

For indices i = 0…N−1 the historical fit is a + bi, where b = Σ(i−ī)(xᵢ−μ)/Σ(i−ī)² and a = μ−bī. The displayed slope is 100b/|μ| percent per record, or zero if μ is zero. The yellow forecast anchors to the last observation and then shows 20 future estimates. Its 20th value and band half-width (upper minus lower divided by two) appear beneath the chart.

The forecast constructs 28 features from the last 32 readings. Extra Trees, ridge, persistence and the training mean contribute a convex blend with validation weights. Training, blending and absolute residual calibration use chronological blocks. At each horizon the width on either side of the prediction is the empirical 95th percentile of absolute calibration errors. It is a nominal marginal band. Constant or short stored histories fall back to the fitted line with half-width 1.96 times the sample standard deviation of fit residuals. The forecast tests and feature details are in [ML.md](ML.md).

The forecast warning requires the latest Individuals point to be inside the limits and four consecutive predictions to exceed UCL + margin or fall below LCL − margin. The margin is (UCL−LCL)/12. A historical fitted slope with absolute value at least 0.05% per record triggers a separate informational alert. EWMA, CUSUM and p alerts use their latest points. The subgroup alert counts outside-limit points among the latest 10 X̄ points. Older signals can remain visible on the charts after those alerts clear.

## Process health out of 100

Let d = positive outcomes / usable records. Let q = outside-limit chart points / all points across the eight SPC charts. A CUSUM observation counts once even though it has two accumulators. The forecast contributes zero points to that denominator. Individual, EWMA and CUSUM observations each contribute one point per usable record. MR has N−1, each subgroup chart has floor(N/m), and the p chart has ceil(N/bin size).

```text
H = 100(1 − 0.8d)(1 − 0.5q)
    − 10 · indicator(latest EWMA outside)
    − 10 · indicator(latest CUSUM outside)
```

Clamp H to [0,100] and round to one decimal before assigning the badge. Excellent is 85 or above, Stable starts at 70, Watch starts at 50, and lower scores are Critical. The meter target is 85. For example, d = 0.10 and q = 0.04 with only a current EWMA alarm gives 100 × 0.92 × 0.98 − 10 = **80.2**, Stable. This index combines observations and repeated chart signals as a dashboard heuristic. It is not yield or an estimate of the probability of passing inspection.

## Two outcome-risk modes

**Stored risk.** The model uses complete rows of process features. It standardizes each feature using the training mean and population standard deviation, using scale 1 for an invariant feature. Regularized logistic regression estimates p(x) = 1/[1+exp(−(β₀+Σβₖzₖ))]. A chronological split uses the first 75% by default and shifts the holdout to the last max(15, floor(0.1N)) records if a class is missing from either segment. A one-class training block yields an unavailable score. ROC-AUC and balanced accuracy are suppressed if the test set has one class or fewer than five rows. Balanced accuracy averages sensitivity and specificity at the classifier decision threshold. Skill is weak below 0.60 AUC or when unavailable, moderate from 0.60 and strong from 0.75.

The visible risk is the mean of p(x) over up to 30 most recent complete records. The baseline is the complete-row positive rate of the analysis window. The four largest absolute standardized coefficients are shown with their signs and latest feature values. Bar lengths are relative to the largest displayed coefficient. Coefficients represent associations. They do not measure causes.

**Simulated risk.** Under the simulator's schedule, let f be the number of forced positive outcomes in the next 30 records and b the positive fraction of complete source rows. The expected positive fraction is [f + (30−f)b]/30. At injection, f = 5 because ages 26–30 lie inside that horizon. The score increases as more scheduled outcomes enter the forecast window, and can decline as the scheduled period runs out. With b = 10%, f = 5 gives 25%; f = 30 gives 100%. The baseline remains 10% after recovery. The live panel names the horizon and shows f explicitly. The separate 20-record sensor forecast receives no event schedule.

Both panels show 100 × risk rounded to one decimal, with a ratio calculated from the underlying values. Elevated starts at 1.25 times the baseline, High at 2 times. With a zero baseline, the ratio is unavailable and any positive risk is High. The panel shows the underlying observed outcome rate separately in the summary even when the forward-looking simulated rate is higher.

## Verification and display conventions

- Row counts use the usable analysis snapshot. Method metadata shows the source row and parameter counts. Subgroup and bin information identifies settings rather than assuming the final group or bin is full.
- The overview reports the latest and mean in engineering units and provides the observed outcome count and rate. Per-chart badges count points from that chart. The overview's outside-limit share pools the eight chart counts.
- Chart summaries, tooltips and the plot use the same API snapshot. Browser formatting rounds only for display. CUSUM tooltips use the signed plotted values. Dates and status times use the browser locale settings.
- The numerical regression suite checks both lines and modes at subgroup sizes 2, 5 and 10. It independently recalculates observations, subgroup statistics, all SPC limits and flags, p-bin counts and rates, fitted values, forecast indices and bounds, pooled counts, health labels and risk equations. Live API tests check injection, increasing scenario risk, session isolation and recovery. Run `uv run --locked python -m pytest -q`.
- The presentation check passed 33 backend tests and 60 API combinations covering every monitored parameter and available tool selection in both modes. A Chrome check on the Docker deployment compared the plotted series, control limits and summary and risk displays against the API on both lines in stored mode, normal live mode and during injection.
- Core implementation is in [SPC calculations](app/spc.py), [analysis and health](app/main.py), [stored risk](app/model.py), [simulation](app/simulation.py), [forecasts](app/forecast.py) and [chart rendering](frontend/src/lib/charts.ts).
