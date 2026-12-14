import type {
  IChartApi,
  ISeriesApi,
  ISeriesPrimitive,
  IPrimitivePaneRenderer,
  IPrimitivePaneView,
  SeriesAttachedParameter,
  SeriesType,
  Time,
  UTCTimestamp,
} from 'lightweight-charts';

export interface OverlayBoxItem {
  id: string;
  status: 'open' | 'closed';
  side: 'long' | 'short';
  entryTime: UTCTimestamp;
  endTime: UTCTimestamp;
  entryPrice: number;
  stopPrice?: number;
  targetPrice?: number;
  exitPrice?: number;
  rRatio?: string;
  livePnlText?: string;
  livePnlPositive?: boolean;
  closedProfit?: boolean;
}

class TradeOverlayRenderer implements IPrimitivePaneRenderer {
  private readonly items: OverlayBoxItem[];
  private readonly chart: IChartApi | null;
  private readonly series: ISeriesApi<SeriesType> | null;

  constructor(
    items: OverlayBoxItem[],
    chart: IChartApi | null,
    series: ISeriesApi<SeriesType> | null,
  ) {
    this.items = items;
    this.chart = chart;
    this.series = series;
  }

  draw(target: Parameters<IPrimitivePaneRenderer['draw']>[0]): void {
    if (!this.chart || !this.series || this.items.length === 0) return;

    target.useBitmapCoordinateSpace((scope) => {
      const ctx = scope.context;
      const timeScale = this.chart!.timeScale();
      const ratioX = scope.horizontalPixelRatio;
      const ratioY = scope.verticalPixelRatio;

      for (const item of this.items) {
        const x1Raw = timeScale.timeToCoordinate(item.entryTime);
        const x2Raw = timeScale.timeToCoordinate(item.endTime);
        const yEntryRaw = this.series!.priceToCoordinate(item.entryPrice);

        if (yEntryRaw === null) continue;
        const x1 = (x1Raw ?? 0) * ratioX;
        const x2 = Math.max((x2Raw ?? scope.bitmapSize.width / ratioX) * ratioX, x1 + 24 * ratioX);
        const yEntry = yEntryRaw * ratioY;
        const isClosed = item.status === 'closed';
        const alphaMult = isClosed ? 0.45 : 1;

        // Target (green) box
        if (item.targetPrice !== undefined) {
          const yTargetRaw = this.series!.priceToCoordinate(item.targetPrice);
          if (yTargetRaw !== null) {
            const yTarget = yTargetRaw * ratioY;
            const top = Math.min(yEntry, yTarget);
            const height = Math.max(Math.abs(yTarget - yEntry), 2);
            ctx.fillStyle = `rgba(21, 113, 95, ${0.15 * alphaMult})`;
            ctx.fillRect(x1, top, x2 - x1, height);
            ctx.strokeStyle = `rgba(21, 113, 95, ${0.45 * alphaMult})`;
            ctx.lineWidth = ratioX;
            ctx.strokeRect(x1, top, x2 - x1, height);
          }
        }

        // Stop (red) box
        if (item.stopPrice !== undefined) {
          const yStopRaw = this.series!.priceToCoordinate(item.stopPrice);
          if (yStopRaw !== null) {
            const yStop = yStopRaw * ratioY;
            const top = Math.min(yEntry, yStop);
            const height = Math.max(Math.abs(yStop - yEntry), 2);
            ctx.fillStyle = `rgba(181, 71, 47, ${0.15 * alphaMult})`;
            ctx.fillRect(x1, top, x2 - x1, height);
            ctx.strokeStyle = `rgba(181, 71, 47, ${0.45 * alphaMult})`;
            ctx.lineWidth = ratioX;
            ctx.strokeRect(x1, top, x2 - x1, height);
          }
        }

        // Closed trade entry -> exit dashed connector
        if (isClosed && item.exitPrice !== undefined) {
          const yExitRaw = this.series!.priceToCoordinate(item.exitPrice);
          if (yExitRaw !== null) {
            const yExit = yExitRaw * ratioY;
            ctx.save();
            ctx.beginPath();
            ctx.setLineDash([4 * ratioX, 4 * ratioX]);
            ctx.strokeStyle = item.closedProfit ? '#15715f' : '#b5472f';
            ctx.lineWidth = 1.5 * ratioX;
            ctx.moveTo(x1, yEntry);
            ctx.lineTo(x2, yExit);
            ctx.stroke();
            ctx.restore();
          }
        }

        // R:R badge
        if (item.rRatio && !isClosed) {
          ctx.save();
          ctx.font = `600 ${Math.round(11 * ratioY)}px "Google Sans", sans-serif`;
          const label = `R:R ${item.rRatio}`;
          const tw = ctx.measureText(label).width + 10 * ratioX;
          const bh = 18 * ratioY;
          const bx = x1 + 6 * ratioX;
          const by = yEntry - bh - 4 * ratioY;
          ctx.fillStyle = '#0a332c';
          ctx.fillRect(bx, by, tw, bh);
          ctx.fillStyle = '#fcf9f7';
          ctx.fillText(label, bx + 5 * ratioX, by + 13 * ratioY);
          ctx.restore();
        }

        // Live P&L pill on open position
        if (!isClosed && item.livePnlText) {
          ctx.save();
          ctx.font = `600 ${Math.round(11 * ratioY)}px "Google Sans", sans-serif`;
          const tw = ctx.measureText(item.livePnlText).width + 12 * ratioX;
          const bh = 20 * ratioY;
          const bx = Math.max(x2 - tw - 6 * ratioX, x1 + 6 * ratioX);
          const by = yEntry - bh / 2;
          ctx.fillStyle = item.livePnlPositive ? '#15715f' : '#b5472f';
          ctx.fillRect(bx, by, tw, bh);
          ctx.fillStyle = '#fcf9f7';
          ctx.fillText(item.livePnlText, bx + 6 * ratioX, by + 14 * ratioY);
          ctx.restore();
        }
      }
    });
  }
}

class TradeOverlayPaneView implements IPrimitivePaneView {
  private readonly source: TradeOverlayPrimitive;

  constructor(source: TradeOverlayPrimitive) {
    this.source = source;
  }

  zOrder(): 'bottom' {
    return 'bottom';
  }

  renderer(): IPrimitivePaneRenderer {
    return new TradeOverlayRenderer(
      this.source.items,
      this.source.chart,
      this.source.series,
    );
  }
}

export class TradeOverlayPrimitive implements ISeriesPrimitive<Time> {
  items: OverlayBoxItem[] = [];
  chart: IChartApi | null = null;
  series: ISeriesApi<SeriesType> | null = null;
  private requestUpdate?: () => void;
  private readonly paneView = new TradeOverlayPaneView(this);

  attached(param: SeriesAttachedParameter<Time>): void {
    this.chart = param.chart;
    this.series = param.series;
    this.requestUpdate = param.requestUpdate;
  }

  detached(): void {
    this.chart = null;
    this.series = null;
    this.requestUpdate = undefined;
  }

  paneViews(): readonly IPrimitivePaneView[] {
    return [this.paneView];
  }

  setItems(items: OverlayBoxItem[]): void {
    this.items = items;
    this.requestUpdate?.();
  }
}
