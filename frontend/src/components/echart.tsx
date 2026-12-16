"use client";

import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";
import * as echarts from "echarts/core";
import { LineChart, ScatterChart } from "echarts/charts";
import {
  AriaComponent,
  DataZoomComponent,
  GridComponent,
  LegendComponent,
  MarkAreaComponent,
  MarkLineComponent,
  TooltipComponent,
  VisualMapPiecewiseComponent,
} from "echarts/components";
import { CanvasRenderer } from "echarts/renderers";
import type { EChartsOption } from "echarts";
import type { Analysis, ChartKind } from "@/lib/types";

echarts.use([
  LineChart,
  ScatterChart,
  GridComponent,
  TooltipComponent,
  LegendComponent,
  DataZoomComponent,
  MarkLineComponent,
  MarkAreaComponent,
  AriaComponent,
  VisualMapPiecewiseComponent,
  CanvasRenderer,
]);

export interface EChartHandle {
  toPng: (background: string) => string | null;
}

interface LiveZoom {
  key: string;
  first: number;
  span: number;
  follow: boolean;
  full: boolean;
}

interface Props {
  kind: ChartKind;
  data: Analysis;
  option: EChartsOption;
  className?: string;
  label: string;
}

export const EChart = forwardRef<EChartHandle, Props>(function EChart(
  { kind, data, option, className, label },
  ref,
) {
  const zoom = useRef<LiveZoom | null>(null);
  const host = useRef<HTMLDivElement>(null);
  const chart = useRef<echarts.ECharts | null>(null);

  useImperativeHandle(ref, () => ({
    toPng: (background: string) =>
      chart.current?.getDataURL({ type: "png", pixelRatio: 2, backgroundColor: background }) ?? null,
  }));

  useEffect(() => {
    if (!host.current) return;
    const instance = echarts.init(host.current, null, { renderer: "canvas" });
    chart.current = instance;
    const observer = new ResizeObserver(() => instance.resize());
    observer.observe(host.current);
    return () => {
      observer.disconnect();
      instance.dispose();
      chart.current = null;
    };
  }, []);

  useEffect(() => {
    const instance = chart.current;
    if (!instance) return;
    if (!data.live || !Array.isArray(option.dataZoom)) {
      zoom.current = null;
      instance.setOption(option, { notMerge: true, lazyUpdate: true });
      return;
    }

    const { param, group, window, subgroup, bin_size } = data.filter;
    const key = JSON.stringify([data.dataset.id, kind, param, group, window, subgroup]);
    const stride = kind === "pchart" ? bin_size : ["xbar", "r", "s"].includes(kind) ? subgroup : 1;
    const offset = (data.live.sequence - data.summary.rows) / stride;
    const horizon = kind === "trend" ? data.charts.trend.forecast.length : 0;
    const last = data.charts[kind].points.length - 1 + horizon;
    if (zoom.current?.key !== key) zoom.current = null;
    const saved = zoom.current;
    let dataZoom = option.dataZoom;
    if (saved) {
      // Keep historical selections on the same records as the rolling window advances.
      const span = saved.full ? last : Math.min(saved.span, last);
      const latestStart = last - span;
      const start = saved.follow
        ? latestStart
        : Math.max(0, Math.min(latestStart, Math.round(saved.first - offset)));
      dataZoom = dataZoom.map((control) => ({ ...control, startValue: start, endValue: start + span }));
    }
    instance.setOption({ ...option, animation: false, dataZoom }, { notMerge: !saved });

    const rememberZoom = () => {
      const controls = instance.getOption().dataZoom as { startValue: number; endValue: number }[];
      const { startValue: start, endValue: end } = controls[0];
      zoom.current = {
        key,
        first: offset + start,
        span: end - start,
        follow: end === last,
        full: start === 0 && end === last,
      };
    };
    instance.on("datazoom", rememberZoom);
    return () => {
      instance.off("datazoom", rememberZoom);
    };
  }, [data, kind, option]);

  return <div ref={host} role="img" aria-label={label} className={className} />;
});
