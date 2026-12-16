# SolarSPC-ML | A guide for the judges

## The 30-second explanation

> SPC stands for Statistical Process Control. We use it to distinguish ordinary variation from changes worth investigating. Our dashboard shows what the process has done and forecasts the next 20 readings. During a demo, a simulator gradually shifts one measurement. The model sees the early readings of that shift and estimates where the measurement is heading. If four consecutive forecasts go far enough beyond a control limit while the current reading is still inside, we show a warning. That can give an operator time to investigate before the simulated quality failures begin.

**The distinction to remember** is between the start of drift, a measurement crossing a control limit, and a product failing inspection. These are three separate events. The model needs observable evidence of drift. The demo measures how early it warns relative to the other two events.

## 1. Walk through the dashboard

1. Open [the dashboard](http://localhost:8000). Select **Cell process line**, **Chamber temperature**, all tools and a 2,000-record window. Begin with **Stored data** to show a fixed historical analysis.
2. Switch to **Simulated live**. The initial 600 observations give the charts a history immediately. The first request may take a few seconds while the server trains and caches the model.
3. Open **Forecast** under **Control charts**. Point out the measured history, the straight historical fit, the future estimates and the uncertainty band. Each step on this axis represents one record.
4. Click **Simulate anomaly** once. The button names the affected parameter. Watch the forecasts change, then look at **Needs attention** for **Forecast control-limit crossing**. The alert is recalculated at each refresh and can disappear when the latest value goes outside the limits.
5. Show the Individuals chart, EWMA and CUSUM. Later, show the p-chart to explain when the simulated inspection flags increased. The process input recovers after about 36 seconds. The rolling history still contains the excursion, so some charts can remain elevated.
6. Switch to **Roll-to-roll printed PV** and select **Electrode air temperature**. Its measurements usually change more smoothly. Switch back to stored mode to see the original CSV analysis again.

The simulator uses randomness. An existing SPC signal can appear before you click, and the forecast warning can be brief or absent. A useful fallback is the measured example in section 2. The button state simply confirms that the simulator accepted your request. The forecast alert is the model-based evidence.

## 2. A real example you can explain on a whiteboard

This trace came from the cell-line benchmark with random seed 1001, 600 warm-up readings and 100 more ordinary readings. The selected parameter was chamber temperature. At the ninth reading after injection, these were the values.

| Quantity | Value | Meaning |
|---|---:|---|
| Latest observation | 88.1622 °C | Still within the Individuals limits |
| Lower control limit | 61.2733 °C | Lower edge of the current statistical range |
| Upper control limit | 89.1472 °C | Upper edge of the current statistical range |
| Extra warning margin | 2.3228 °C | (89.1472 − 61.2733) / 12 |
| Upper warning threshold | 91.4700 °C | Upper limit plus the extra margin |

| Forecast step from that observation | Predicted °C | Above 91.4700 °C? |
|---|---:|---|
| +13 | 91.1637 | No |
| +14 | 91.6435 | Yes |
| +15 | 92.5278 | Yes |
| +16 | 92.6304 | Yes |
| +17 | 93.1638 | Yes |

The first qualifying run started at **+14**. All four forecasts were available together at reading 9. The dashboard could issue the warning immediately. Waiting for 14 more observations would defeat the purpose.

The simulator forces the quality flag high from reading 26. The warning therefore led that scripted event by **26 − 9 = 17 records**, or **8.5 seconds** at two records per second. The +14 refers to a projected measurement crossing. The 17 refers to the observed lead time to the scripted quality event. They answer different questions.

## 3. What the data represents

| Dashboard line | Stored source | Ordering | Quality label |
|---|---|---|---|
| Cell process line | 4,219 semiconductor process rows in `semiconductor_quality_control.csv` | Sorted by timestamp, optionally filtered by tool | `Defect` |
| Roll-to-roll printed PV | 11,800 digital-twin records in `dataset_1.csv` | File order along the printed material | `outlier`, a proxy for unusual output |

The cell data represents a related manufacturing process. Printed-PV records describe a digital twin. Neither source establishes performance on the university partner's production line. In stored mode, 20 records need not span 10 seconds. That conversion applies only to the demo clock.

The second printed CSV has a different schema and block structure. The diffusion archives, robot workbook and wafer images describe other measurements. The project has no verified mapping that aligns their rows or images with these two lines. Joining by row number could teach the model relationships invented by the join.

### Three questions, three calculations

| Question | Calculation | Data available to it |
|---|---|---|
| Has the process already changed? | Eight SPC charts | Observations or recorded quality flags in the displayed window |
| Where is this parameter heading? | Multi-step regression ensemble | The last 32 observations of the selected parameter, plus learned model parameters |
| How unusual is recent quality risk? | Separate logistic regression | Multiple process features and historical quality labels in the window |

The backend builds one snapshot and uses it for the charts, summary, risk panel and alerts. The two data modes share the analysis code. The simulator never writes back to the CSVs.

## 4. How the server generates live readings

### A clock and a rolling history

The browser calls `POST /api/datasets/{id}/live` and waits about one second after each response before requesting the next snapshot. FastAPI measures elapsed time with a monotonic clock and generates the missing records at **two per second**. A slow response can deliver several new readings together. This is HTTP polling. The server does not need a permanently open WebSocket.

A stream belongs to a browser session, line and tool selection. Changing the parameter lets you inspect another column of the same stream. Changing tools or lines selects a separate stream. The backend retains up to 20,000 readings per stream and caches 12 streams in memory. Restarting the backend clears them. Turning live mode off and back on starts a new session.

### Making new values resemble the source

1. Select complete rows for the line and tool. Calculate each feature's source mean μ and standard deviation σ.
2. Sample whole rows with replacement. This keeps some relationships between features from the same record. The sampled row also supplies the ordinary quality flag.
3. Standardize each measurement as `z = (x − μ) / σ`. Add independent Gaussian jitter. The new input is approximately `0.995 × z + 0.1 × noise`, where the noise has mean zero and standard deviation one.
4. Give the process memory using the equation below. Convert the resulting standardized reading back to engineering units with `x = μ + σ × state`. Round particle counts to nonnegative integers.

```text
state[t] = ρ × state[t−1] + √(1 − ρ²) × input[t]
```

This is a first-order autoregressive process, often called AR(1). The coefficient ρ controls how strongly the previous reading influences the next. The square-root factor helps keep the long-run variance stable when the inputs are independent and standardized.

- **Cell line** uses ρ = 0. Its stored chamber temperature has almost no lag-one correlation, so each ordinary observation is largely independent.
- **Printed PV** uses ρ = 0.96. This gives smoothly evolving measurements. It is a chosen demo setting shared by the line. Actual persistence varies by sensor.
- **Constant settings** such as stored web speed and electrode flow have no observed variation to estimate. The simulator assumes a small spread of 0.1% of the absolute mean, with a numerical floor, and uses random noise. This is an explicit assumption.

### What the anomaly button changes

The next live request includes `inject=true`. The simulator records the current sequence number and monitored parameter. It adds the following offset to that parameter's ordinary readings. The offset is measured in standard deviations of the source, which can differ from the chart's rolling estimate.

| Records since injection | Approximate elapsed time | What changes |
|---|---:|---|
| 0 | 0 s | The event is registered. Previously generated readings stay unchanged. |
| 1–25 | 0.5–12.5 s | The offset rises by 6/32 of a source standard deviation per reading. Ordinary flags still apply. |
| 26–32 | 13–16 s | The offset reaches +6σ. The simulator starts forcing quality flags to 1 at record 26. |
| 33–52 | 16.5–26 s | The offset remains at +6σ while measurements continue to fluctuate. |
| 53–56 | 26.5–28 s | Recovery begins. Forced flags continue through record 56. |
| 57–72 | 28.5–36 s | Ordinary sampled flags resume. The offset falls to zero by record 72. |

The forced flags illustrate a delay between the onset of process drift and inspection outcomes. They are scripted assumptions. Ordinary sampled flags can also occur earlier. The simulator allows one active excursion per stream, and the button generates an upward drift. Training includes downward examples too.

## 5. How the 20-record forecast learns

### Turn a time series into training examples

Imagine a strip of 52 consecutive temperatures. The first 32 are what an operator could see at a given moment. The next 20 are what actually happened afterward. During training, those 20 known values act as the answers. Slide the strip forward one position to create another example.

```text
Example 1      input 1 … 32    →    targets 33 … 52
Example 2      input 2 … 33    →    targets 34 … 53
Live use       last 32 seen    →    estimates +1 … +20
```

This is **direct multi-output regression**. The model estimates all 20 future values together. It avoids repeatedly treating its own first prediction as a new observation, which can compound errors. In live mode the input covers 16 seconds and the horizon covers 10 seconds.

### Extract 28 features from the last 32 readings

| Features | Count | Why they help |
|---|---:|---|
| Most recent eight levels | 8 | Show the current level and shape |
| Four consecutive differences from the last five levels | 4 | Show immediate direction and rate of change |
| Mean, standard deviation, second-half mean minus first-half mean, and standard deviation of differences for each of 4, 8, 16 and 32 readings | 16 | Compare short and sustained movement, variation and roughness |

For example, the last four readings 74, 75, 77, 78 have a first-half mean of 74.5 and a second-half mean of 77.5. Their difference is +3. If several window sizes also show a rise, the trained model can distinguish that pattern from a single spike. A small positive difference alone does not trigger the alert.

### Choose the prediction target

The code standardizes values using the mean and spread of the training portion. It calculates lag-one autocorrelation, which measures how closely a reading follows its predecessor. Above 0.5 the learned regressors predict *changes from the latest reading*. The code adds that reading back to obtain future levels. Otherwise the regressors learn standardized future levels directly. This lets a smooth sensor retain its current level while a noisy sensor can return toward its typical level.

### Combine four forecasting methods

| Candidate | How it works | When it helps |
|---|---|---|
| Extra Trees | Averages 48 randomized decision trees. Each tree learns splits on the 28 features and stores a 20-value average in each leaf. Depth is capped at 12, each leaf needs six examples and each split considers a random 80% of features. | Nonlinear patterns such as a rise that becomes meaningful only after several readings |
| Ridge regression | Fits a linear relationship for each horizon using standardized features. A penalty of 50 on squared coefficient size discourages extreme weights on similar inputs. | Smooth trends and correlated features |
| Persistence | Repeats the latest observation for all 20 steps. | Slowly changing sensors |
| Training mean | Repeats the training average. | Noisy data with little predictable structure |

The ensemble learns one set of four weights per fitted model. Each weight is between zero and one and they sum to one. SciPy's SLSQP optimizer minimizes average squared error across validation examples and all 20 horizons. It can give an unhelpful candidate zero weight. Equal weights are the fallback if optimization fails.

```text
forecast[h] = w₁ × trees[h] + w₂ × ridge[h] + w₃ × latest + w₄ × training_mean
```

An example from the fitted live cell model gave Extra Trees about 96.3% weight and ridge 3.7%. For stored chamber temperatures, the fitted model gave ridge about 50.5%, the mean 49.1% and persistence 0.4%. The same system behaves differently when a training series has predictable excursions. The API exposes fitted weights in `charts.trend.weights`.

### Which data trains which model?

**Stored mode** fits a model for the source, tool and selected parameter using the full available series for that selection. The displayed window controls the plotted history and SPC limits. Changing its length does not retrain the forecaster. If fewer than 300 usable observations exist or the series is constant, the chart keeps the original straight-line projection. A constant history cannot teach the model what a change looks like.

**Live mode** uses a separate model per line. A repeatable training generator with seed 731 creates 16,000 standardized readings. It combines Gaussian noise with the line's persistence and adds excursions every 180 records after an initial quiet period. The excursions vary in direction, size (4–8σ), rise (18–49 records), hold (10–34) and recovery (12–34). This teaches the model several shapes. The dashboard's actual stream uses resampled source rows, independent noise and the specific button profile described above.

At prediction time the simulator converts the chosen measurement into source-standardized units so different parameters on a line can use the same live model. It converts predictions back into the parameter's units. The model receives only the past measurements. The button state, time since injection, scripted failure index and future flags are absent from its inputs.

The live training and evaluation scenarios share a family of gradual excursions. That makes the demo useful for explaining drift. It also limits what we can infer about unfamiliar failures such as an abrupt break with no precursor.

### Keep time order and estimate uncertainty

The training routine divides the supplied series chronologically. It excludes examples whose 20 target readings straddle a boundary. Inputs can include observations from just before a boundary because they would already have been known.

| Portion of the supplied series | Purpose |
|---|---|
| First 60% | Estimate scaling, choose the target type and fit the trees and ridge |
| Next 20% | Choose blend weights using later prediction errors |
| Final 20% | Calibrate the uncertainty band using errors from the fixed blend |

For each horizon separately, take the 95th percentile of absolute calibration errors and add and subtract that distance from the point prediction. A horizon with larger historical misses gets a wider band. The band estimates **individual forecast error**. It offers no guarantee that all 20 future readings will fall inside together. The benchmark below measures actual coverage on unseen rows.

Training happens on first use and the server caches the result. Each refresh supplies fresh observations to a fixed model. The straight line over past data is still a least-squares fit. Its slope and the separate trend-direction alert describe past movement.

## 6. From forecast to warning

The Individuals chart centers on the current window mean. Ordinarily it estimates σ as the average absolute change between consecutive readings divided by 1.128. When lag-one autocorrelation exceeds 0.8, consecutive changes can be tiny despite a broad range. The code then uses the overall sample standard deviation. Above the same threshold, X̄, EWMA and CUSUM limits are widened by AR(1) variance factors, so ordinary wander on the printed PV line does not read as an excursion. This threshold serves a different purpose from the forecaster's 0.5 threshold.

```text
UCL = mean + 3σ                     LCL = mean − 3σ
margin = (UCL − LCL) / 12 ≈ 0.5σ
```

The alert checks three conditions.

1. The latest observed reading is inside the Individuals limits and the limits have positive width.
2. Scan the 20 point predictions for four consecutive values **all above** UCL + margin or **all below** LCL − margin.
3. If such a run exists, raise **Forecast control-limit crossing** and report the first step of the earliest qualifying run.

Four forecasts from one snapshot are enough. The rule does not wait for four dashboard refreshes. It ignores the uncertainty band when deciding whether to alert. The extra margin and run length reduce sensitivity to isolated excursions at the cost of missed or later warnings. They are demo choices that would need tuning on plant data.

Control limits describe the behavior of these observations. Specification limits come from engineering requirements. A process can drift statistically while products still pass inspection. The chart limits also move as the window changes, so prolonged drift can gradually widen them. A real deployment would need a reviewed reference period and a policy for updating limits.

## 7. What the other panels tell you

| SPC chart | Question it answers |
|---|---|
| Individuals | Is a single reading unusual for this window? |
| Moving range | Did the measurement jump unusually far between two records? |
| Subgroup mean (X̄) | Has the average of a small consecutive group shifted? |
| Subgroup R | Has the maximum minus minimum within a group grown? |
| Subgroup S | Has the within-group sample standard deviation changed? |
| EWMA | Does the smoothed level show a persistent change? Each new reading gets 20% weight. |
| CUSUM | Are small deviations accumulating in one direction? The reference allowance is 0.5σ and the decision threshold is 5 standardized units. |
| p-chart | What fraction of units in each bin has a positive quality flag? Live bins hold 25 records. Stored bins hold 200 for cells or 500 for printing. |

Subgroup charts use completed groups. The p-chart can show a partial final bin. A change in the selected subgroup size affects X̄, R and S. The forecast still uses 32 past observations.

### The separate risk panel

In live mode, the panel shows scenario risk for the next 30 records. Scheduled positive outcomes count as probability 1 and every other future reading uses the source positive rate. This percentage uses the simulator schedule. The sensor-only ML forecast and its warning run independently. The rest of this section describes stored mode.

Logistic regression learns how multiple standardized process features relate to a positive label on the same row. It normally trains on the first 75% of complete rows in the current window and evaluates on the remaining 25%. The code tries a later split if one portion contains a single class. Insufficient data can leave the model unavailable.

The panel averages predicted probabilities for up to the last 30 rows and compares that number with the window's observed positive rate. Below 1.25 times baseline is Low, from 1.25 to below 2 times is Elevated, and at least 2 times is High. For a 10% baseline, a 16% estimate is Elevated. The strongest standardized coefficients indicate associations. They cannot establish root causes.

ROC-AUC measures how well scores rank positive rows above negative rows. Balanced accuracy averages the correct classification rates for the two classes. These metrics describe the risk classifier. Forecast error and warning lead time require their own measurements. The health score is another calculation based on observed flags, out-of-control points, EWMA and CUSUM.

## 8. What the benchmarks actually measured

### Historical forecasting

[benchmarks.py](benchmarks.py) reserves the last 20% of each series for evaluation. It applies the 60/20/20 division inside the earlier 80%, so the full series contributes approximately 48% fitting, 16% blending, 16% calibration and 20% untouched testing. At each test origin it uses only observations already available, forecasts 20 records and advances by 20. This produces 42 complete forecasts per cell parameter and 118 per printed parameter. The model stays fixed during the test.

**RMSE** is the square root of the average squared difference between predicted and actual readings. It has the sensor's units and penalizes large misses. Compare methods within a row. **Coverage** is the share of actual readings inside the nominal 95% band.

| Parameter | Previous line fit RMSE | Repeat last | Window mean | Ensemble | Coverage |
|---|---:|---:|---:|---:|---:|
| Chamber temperature | 4.89048 | 6.91019 | 4.88824 | 4.89412 | 96.2% |
| Vacuum pressure | 0.049317 | 0.070496 | 0.049217 | 0.049213 | 96.3% |
| Gas flow | 10.4207 | 14.5765 | 10.4342 | 10.4181 | 94.9% |
| RF power | 48.0157 | 66.5998 | 47.9698 | 48.0534 | 96.2% |
| Particle count | 257.868 | 369.506 | 257.292 | 257.632 | 94.5% |
| Vibration | 0.004889 | 0.006931 | 0.004882 | 0.004879 | 96.9% |
| Electrode heater temperature | 0.039548 | 0.038864 | 0.039360 | 0.030912 | 88.7% |
| Electrode air temperature | 0.190351 | 0.005632 | 0.129933 | 0.005185 | 95.0% |
| Electrode humidity | 0.424118 | 0.035954 | 0.208562 | 0.033021 | 99.0% |
| Stage 1 temperature | 0.025326 | 0.035890 | 0.025302 | 0.024863 | 90.8% |

For printed air temperature, RMSE fell about **97.3% versus the old straight line** and **7.9% versus repeating the last value**. The second comparison matters because a slowly changing sensor makes persistence a strong baseline. Chamber temperature was slightly worse than the previous fit. Its ordinary historical fluctuations offer little predictive signal. A deliberate sustained drift is a different task. The two constant printed settings were skipped. The heater's 88.7% coverage illustrates why the 95% band should be described as nominal.

### Warning experiment

For each default parameter, 100 runs used seeds 1000–1099. Each run started with 600 warm-up readings, followed by 100 ordinary records and one upward excursion. The benchmark checked forecasts at every record, including the first 25 after injection. The first forced quality flag was at record 26. It excluded the injection instant itself.

| Measure | Cell chamber temperature | Printed electrode air temperature |
|---|---:|---:|
| Runs with a warning before forced flags | 100 / 100 | 76 / 100 |
| Runs without that warning | 0 / 100 | 24 / 100 |
| Runs warning before both the first observed post-injection Individuals breach and forced flags | 52 / 100 | 76 / 100 |
| Median lead among runs with warnings | 15 records (7.5 s) | 12 records (6 s) |
| Warning snapshots during ordinary operation | 4 / 10,000 (0.04%) | 104 / 10,000 (1.04%) |

**Why are the cell counts 100 and 52 different?** A noisy temperature can go outside the limit once, then return inside. The model can issue a warning on that return before the forced flags start. This counts as timely relative to the scripted quality event, but it did not anticipate the first observed breach. For a claim about predicting the first breach, use the stricter row.

The nominal counts are snapshots with a forecast warning. Multiple neighboring snapshots can belong to one episode. These figures exclude conventional SPC alarms. The UI can skip a brief warning between polls. The experiment covers one simulated event type and the default parameter on each line. It does not measure a real factory's defect detection rate.

## 9. Questions the judges may ask

**Does the forecast know when I click the button?**

The simulator knows. The forecasting function receives only the recent numeric history and model scaling information. The warning function also receives the current Individuals chart. Neither receives the event schedule. If an unforeseen event has no measurable precursor, this method cannot reliably anticipate it.

**Why use ML when there is already EWMA or CUSUM?**

EWMA and CUSUM summarize observed changes. A forecast estimates future levels at specific horizons. Either can signal first. We have measured warnings against the Individuals limit and forced outcomes. Claiming superiority over every SPC rule would need a separate timing comparison.

**Does a warning mean a wafer will fail?**

It means a sustained excursion is projected. Inspection results, engineering specifications and an agreed response procedure would be needed to decide what to do on a real line.

**Why use an ensemble instead of a single complex model?**

Different signals favor different assumptions. We give the learned models and simple baselines the same validation examples and let later error determine their weights. The historical chamber result shows why including simple baselines is essential.

**What would it take to deploy this in a factory?**

Collect synchronized telemetry and confirmed inspection outcomes by lot, tool and recipe. Define the engineering limits, forecast horizon and acceptable false alarms per shift. Evaluate on later production runs, compare warning time against existing rules and investigate missed events. Start with a monitored advisory trial before making operational decisions.

## 10. Reproduce and inspect

Run these from the repository root with Python 3.12 and uv available.

```sh
uv run --locked python -m pytest -q
uv run --locked python -m benchmarks
```

| Source | What to look for |
|---|---|
| [Data registry](app/datasets.py) | Columns, ordering, filtering and outcome meanings |
| [Simulation](app/simulation.py) | `simulation_model`, `Simulation.append`, `snapshot` and `trend` |
| [Forecast](app/forecast.py) | `features`, `train`, `sustained_crossing` and `crossing` |
| [SPC](app/spc.py) | Limits, statistics and historical straight-line fit |
| [Risk classifier](app/model.py) | `predict_risk` and its metrics |
| [API](app/main.py) | `build_analysis` combines the charts and alerts |
| [Dashboard](frontend/src/app/page.tsx) | Polling, session changes and anomaly requests |
| [Verification](tests/test_live.py) | Snapshot consistency, session isolation, recovery and calibration checks |

**A useful closing line** is “We can quantify how much warning time this design provides under a controlled drift scenario. The next experiment is to measure that same lead time against real, time-aligned inspection results.”
