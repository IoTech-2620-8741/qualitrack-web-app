import {
  Component,
  OnInit,
  computed,
  inject,
  signal,
  ChangeDetectionStrategy,
} from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { BaseChartDirective } from 'ng2-charts';
import { ChartData, ChartOptions } from 'chart.js';

import { TrackingStore, recentPeriod } from '../../../application/tracking.store';
import { EnvironmentSelector } from '../../../../shared/presentation/components/environment-selector/environment-selector';
import {
  MonitoredMetric,
  metricDefinition,
  metricsOf,
} from '../../../domain/model/monitored-metric';
import { DateTimePipe } from '../../../../shared/presentation/pipes/date-time.pipe';
import { SetupNotice } from '../../../../shared/presentation/components/setup-notice/setup-notice';
import { IamStore } from '../../../../iam/application/iam.store';
import { TablePaginator, paginate } from '../../../../shared/presentation/components/table-paginator/table-paginator';
import { PageHeader } from '../../../../shared/presentation/components/page-header/page-header';
import { ListToolbar } from '../../../../shared/presentation/components/list-toolbar/list-toolbar';
import { TRACKING_TABS } from '../../tracking-tabs';

/** Earliest moment the history can be asked for, as a datetime-local value. */
export const MIN_HISTORY_START = '2020-01-01T00:00';

/**
 * Component responsible for displaying historical telemetry information
 * of IoT devices.
 *
 * This view allows users to analyze historical device behavior through:
 * - Telemetry measurements.
 * - Actuation events.
 * - Metric-based filtering.
 * - Time period selection.
 * - Interactive charts with configured thresholds.
 *
 * The component supports historical analysis of environmental conditions
 * by comparing device measurements against the active environmental profile.
 *
 * Chart visualization includes normal and critical threshold references
 * when available.
 */
@Component({
  selector: 'app-telemetry-history',
  standalone: true,
  imports: [
    PageHeader,
    ListToolbar,
    TablePaginator, SetupNotice,
    DateTimePipe,
    DecimalPipe,
    FormsModule,
    TranslatePipe,
    MatButtonModule,
    MatButtonToggleModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatSelectModule,
    MatProgressSpinnerModule,
    BaseChartDirective,
    EnvironmentSelector,
  ],
  templateUrl: './telemetry-history.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './telemetry-history.css',
})
export class TelemetryHistory implements OnInit {
  /** Operations of the tracking module. */
  protected readonly tabs = TRACKING_TABS;

  /** Whether the environment has devices whose history can be asked for. */
  protected readonly canQuery = computed(
    () =>
      !this.store.environmentsEmpty() &&
      !(this.store.environmentId() !== null && !this.store.isLoading() && !this.store.devices().length),
  );

  /** Automatic actions of the period, the most recent first. */
  protected readonly events = computed(() =>
    newestFirst(this.store.history()?.actuationEvents ?? [], (event) => event.occurredAt),
  );

  /** Readings of the period, the most recent first. */
  protected readonly readings = computed(() =>
    newestFirst(this.store.history()?.measurements ?? [], (reading) => reading.measuredAt),
  );

  /** Page of the table shown; ten rows unless the person chooses more. */
  protected readonly eventPage = paginate(() => this.events());

  /** Page of the table shown; ten rows unless the person chooses more. */
  protected readonly readingPage = paginate(() => this.readings());

  /** Records the single table shows: the readings, or the automatic actions of a container monitor. */
  protected readonly recordView = signal<'readings' | 'actions'>('readings');

  /** Whether the device acts by itself, so its automatic actions can be shown. */
  protected readonly hasActions = computed(() => this.store.history()?.device.deviceType === 'CONTAINER_MONITOR');

  /** Table shown: the automatic actions only when the device has them to show. */
  protected readonly shownRecords = computed(() => (this.hasActions() ? this.recordView() : 'readings'));

  protected readonly store = inject(TrackingStore);
  protected readonly iam = inject(IamStore);
  private readonly translate = inject(TranslateService);
  private readonly route = inject(ActivatedRoute);
  private readonly language = toSignal(this.translate.onLangChange, { initialValue: null });

  protected deviceId: number | null = null;
  protected metric: MonitoredMetric | null = null;
  protected from = toLocalInput(new Date(recentPeriod().from));
  protected to = toLocalInput(new Date(recentPeriod().to));
  protected readonly chartMetric = signal<MonitoredMetric | null>(null);
  protected readonly periodError = signal(false);
  protected readonly minDateTime = MIN_HISTORY_START;

  protected readonly selectedDevice = computed(() => this.store.history()?.device ?? null);

  protected readonly deviceMetrics = computed(() => {
    const device = this.store.devices().find((item) => item.id === this.deviceId);
    return device?.deviceType ? metricsOf(device.deviceType) : [];
  });

  /**
   * Retrieves numeric metrics available for chart visualization.
   *
   * Only metrics with numeric readings and configurable thresholds
   * are included because they can be compared against environmental limits.
   */
  protected readonly chartMetrics = computed(() => {
    const metrics = new Set(
      this.store
        .history()
        ?.measurements.filter(
          (reading) => reading.value !== null && metricDefinition(reading.metric)?.configurable,
        )
        .map((reading) => reading.metric),
    );
    return [...metrics];
  });

  /**
   * Determines the metric currently displayed in the chart.
   *
   * If the selected metric is unavailable, the first available
   * chart metric is automatically selected.
   */
  protected readonly activeChartMetric = computed(() => {
    const selected = this.chartMetric();
    return selected && this.chartMetrics().includes(selected)
      ? selected
      : (this.chartMetrics()[0] ?? null);
  });

  /**
   * Builds chart data from historical measurements.
   *
   * The generated chart contains:
   * - Measurement values over time.
   * - Normal threshold references.
   * - Critical threshold references.
   *
   * Threshold lines allow users to visually identify
   * abnormal environmental conditions.
   */
  protected readonly chartData = computed<ChartData<'line'>>(() => {
    this.language();
    const history = this.store.history();
    const metric = this.activeChartMetric();
    if (!history || !metric) return { datasets: [] };
    const points = history.measurements
      .filter((reading) => reading.metric === metric && reading.value !== null)
      .map((reading) => ({ x: Date.parse(reading.measuredAt), y: reading.value as number }));
    const datasets: ChartData<'line'>['datasets'] = [
      {
        label: this.translate.instant('tracking.metrics.' + metric),
        data: points,
        borderColor: '#158378',
        backgroundColor: '#15837818',
        pointRadius: 3,
        borderWidth: 2,
        tension: 0,
      },
    ];
    const threshold = history.profile?.threshold(metric);
    if (threshold && points.length) {
      const first = points[0].x;
      const last = points[points.length - 1].x;
      const line = (value: number | null, label: string, color: string) => {
        if (value === null) return;
        datasets.push({
          label: this.translate.instant(label),
          data: [
            { x: first, y: value },
            { x: last, y: value },
          ],
          borderColor: color,
          borderDash: [6, 4],
          borderWidth: 1.5,
          pointRadius: 0,
          fill: false,
        });
      };
      line(threshold.normalMax, 'tracking.history.normal-max', '#c08a00');
      line(threshold.normalMin, 'tracking.history.normal-min', '#c08a00');
      line(threshold.criticalMax, 'tracking.history.critical-max', '#c62828');
      line(threshold.criticalMin, 'tracking.history.critical-min', '#c62828');
    }
    return { datasets };
  });

  /**
   * Defines chart visualization options.
   *
   * Includes:
   * - Responsive behavior.
   * - Localized labels.
   * - Tooltip formatting.
   * - Axis configuration.
   */
  protected readonly chartOptions = computed<ChartOptions<'line'>>(() => {
    this.language();
    const unit = metricDefinition(this.activeChartMetric() ?? '')?.unit ?? '';
    return {
      responsive: true,
      maintainAspectRatio: false,
      animation: false,
      parsing: false,
      plugins: {
        legend: { position: 'bottom' },
        tooltip: {
          callbacks: {
            title: (items) => this.formatDate(items[0].parsed.x ?? 0),
            label: (item) => `${item.dataset.label}: ${item.parsed.y} ${unit}`,
          },
        },
      },
      scales: {
        x: {
          type: 'linear',
          grid: { display: false },
          ticks: {
            maxTicksLimit: 6,
            maxRotation: 0,
            callback: (value) => this.formatDate(Number(value)),
          },
        },
        y: { title: { display: true, text: unit } },
      },
    };
  });

  /**
   * Initializes the telemetry history view.
   *
   * Restores environment and device information from route parameters
   * when available, otherwise uses the preferred environment.
   */
  async ngOnInit(): Promise<void> {
    await this.store.loadEnvironments();
    const query = this.route.snapshot.queryParamMap;
    const requested = Number(query.get('environmentId'));
    const requestedDevice = Number(query.get('deviceId'));
    const linked = this.store
      .environments()
      .some((environment) => environment.id === requested)
      ? requested
      : null;
    const current =
      linked ??
      this.store.environmentId() ??
      this.store.preferredEnvironmentId() ??
      null;
    if (current !== null)
      await this.changeEnvironment(
        current,
        linked !== null && requestedDevice > 0 ? requestedDevice : null,
      );
  }

  /**
   * Changes the active environment and loads its devices.
   *
   * Selects the preferred device when provided, otherwise defaults
   * to an available environmental device or container monitor.
   */
  protected async changeEnvironment(
    environmentId: number,
    preferredDeviceId: number | null = null,
  ): Promise<void> {
    this.store.rememberEnvironment(environmentId);
    if (this.store.environmentId() !== environmentId || !this.store.devices().length) {
      await this.store.selectEnvironment(environmentId);
    }
    const preferred = this.store.devices().find((device) => device.id === preferredDeviceId);
    this.deviceId =
      preferred?.id ??
      this.store.environmentalDevice()?.id ??
      this.store.containerMonitors()[0]?.id ??
      null;
    this.metric = null;
    await this.search();
  }

  /**
   * Reloads telemetry history after changing the selected device.
   */
  protected changeDevice(): void {
    this.metric = null;
    void this.search();
  }

  /**
   * Executes a telemetry history search.
   *
   * Validates the selected period before requesting information.
   *
   * The allowed range is limited to 31 days to prevent excessive
   * telemetry queries.
   */
  protected async search(): Promise<void> {
    const device = this.store.devices().find((item) => item.id === this.deviceId);
    if (!device) return;
    const from = new Date(this.from);
    const to = new Date(this.to);
    const valid =
      !Number.isNaN(from.getTime()) &&
      !Number.isNaN(to.getTime()) &&
      from >= new Date(MIN_HISTORY_START) &&
      from <= to &&
      to.getTime() - from.getTime() <= 31 * 24 * 3600_000;
    this.periodError.set(!valid);
    if (!valid) return;
    this.chartMetric.set(
      this.metric && metricDefinition(this.metric)?.configurable ? this.metric : null,
    );
    await this.store.loadHistory(
      device,
      { from: from.toISOString(), to: to.toISOString() },
      this.metric,
    );
  }

  /**
   * Formats timestamps according to the current application language.
   */
  private formatDate(value: number): string {
    return new Intl.DateTimeFormat(this.translate.currentLang() || 'en', {
      dateStyle: 'short',
      timeStyle: 'short',
    }).format(new Date(value));
  }
}

/**
 * Converts a date into the format required by datetime-local inputs.
 *
 * The conversion preserves the browser local timezone representation.
 *
 * @param date Date to convert.
 * @returns Local datetime input value.
 */
function toLocalInput(date: Date): string {
  const offset = date.getTimezoneOffset() * 60_000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 16);
}

/**
 * Orders records from the most recent to the oldest.
 *
 * @param records - Records in any order
 * @param moment - Reads the ISO moment of a record
 * @returns A new array, the most recent first
 */
function newestFirst<T>(records: readonly T[], moment: (record: T) => string): T[] {
  return [...records].sort((a, b) => new Date(moment(b)).getTime() - new Date(moment(a)).getTime());
}
