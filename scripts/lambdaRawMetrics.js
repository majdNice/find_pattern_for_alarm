import { CloudWatchClient, GetMetricStatisticsCommand, DescribeAlarmsForMetricCommand, DescribeAlarmsCommand } from "@aws-sdk/client-cloudwatch";
import { LambdaClient, GetFunctionConcurrencyCommand } from "@aws-sdk/client-lambda";
import {TIME_UNITS} from './timeUnits.js';
process.env.AWS_PROFILE = process.env.AWS_PROFILE || "default";

const WINDOW_MONTHS    = 6;
const SECONDS_PER_MONTH = 30 * 24 * 60 * 60;
const MAX_DATAPOINTS   = 1440;            // CloudWatch hard limit per request

async function fetchMetric({ lambdaName, region, metricName, statistic, startTime, endTime,period_seconds }) {
  const client = new CloudWatchClient({ region });

  const chunkMs    = MAX_DATAPOINTS * period_seconds * 1000;
  const startMs    = startTime.getTime();
  const endMs      = endTime.getTime();
  const chunkCount = Math.ceil((endMs - startMs) / chunkMs);

  const chunks = Array.from({ length: chunkCount }, (_, i) => ({
    StartTime: new Date(startMs + i * chunkMs),
    EndTime:   new Date(Math.min(startMs + (i + 1) * chunkMs, endMs)),
  }));

  const responses = await Promise.all(
    chunks.map(({ StartTime, EndTime }) =>
      client.send(new GetMetricStatisticsCommand({
        Namespace:  "AWS/Lambda",
        MetricName: metricName,
        Dimensions: [{ Name: "FunctionName", Value: lambdaName }],
        StartTime,
        EndTime,
        Period:     period_seconds,
        Statistics: [statistic],
      }))
    )
  );

  return responses
    .flatMap(r => r.Datapoints)
    .sort((a, b) => new Date(a.Timestamp) - new Date(b.Timestamp))
    .map(dp => ({
      timestamp: new Date(dp.Timestamp).toISOString(),
      value:     dp[statistic],
    }));
}

export async function getLambdaRawMetrics(lambdaName, region, period_seconds , back_time) {
  const endTime   = new Date();
  const startTime = new Date(endTime.getTime() - back_time * 1000);

  const [invocations, concurrent, durationAvg, durationMax] = await Promise.all([
    fetchMetric({ lambdaName, region, metricName: "Invocations",          statistic: "Sum", startTime, endTime, period_seconds }),
    fetchMetric({ lambdaName, region, metricName: "ConcurrentExecutions", statistic: "Maximum", startTime, endTime, period_seconds }),
    fetchMetric({ lambdaName, region, metricName: "Duration",             statistic: "Average", startTime, endTime, period_seconds }),
    fetchMetric({ lambdaName, region, metricName: "Duration",             statistic: "Maximum", startTime, endTime, period_seconds }),
  ]);

  const invocByTs    = new Map(invocations.map(dp => [dp.timestamp, dp.value]));
  const concurrentByTs   = new Map(concurrent.map(dp => [dp.timestamp, dp.value]));
  const durationAvgByTs  = new Map(durationAvg.map(dp => [dp.timestamp, dp.value]));
  const durationMaxByTs  = new Map(durationMax.map(dp => [dp.timestamp, dp.value]));

  const allTimestamps = new Set([
    ...invocations.map(dp => dp.timestamp),
    ...concurrent.map(dp => dp.timestamp),
    ...durationAvg.map(dp => dp.timestamp),
    ...durationMax.map(dp => dp.timestamp),
  ]);

  const datapoints = [...allTimestamps].sort().map(ts => ({
    timestamp:     ts,
    invocationsMax: invocByTs.get(ts)       ?? null,
    concurrentMax:  concurrentByTs.get(ts)  ?? null,
    durationAvgMs:  durationAvgByTs.get(ts) ?? null,
    durationMaxMs:  durationMaxByTs.get(ts) ?? null,
  }));

  return {
    lambdaName,
    region,
    periodHours:    10,
    windowMonths:   WINDOW_MONTHS,
    startTime:      startTime.toISOString(),
    endTime:        endTime.toISOString(),
    datapointCount: datapoints.length,
    datapoints,
  };
}

export async function getLambdaProperties(lambdaName, metricName, region) {
  const lambda = new LambdaClient({ region });
  const cw     = new CloudWatchClient({ region });

  const [concurrencyResponse, alarmsResponse] = await Promise.all([
    lambda.send(new GetFunctionConcurrencyCommand({ FunctionName: lambdaName })),
    cw.send(new DescribeAlarmsForMetricCommand({
      MetricName: metricName,
      Namespace:  "AWS/Lambda",
      Dimensions: [{ Name: "FunctionName", Value: lambdaName }],
    })),
  ]);
  const alarms = (alarmsResponse.MetricAlarms ?? []).map(a => ({
    name:               a.AlarmName,
    threshold:          a.Threshold,
    statistic:          a.Statistic,
    comparisonOperator: a.ComparisonOperator,
    state:              a.StateValue,
  }));

  return {
    reservedConcurrentExecutions: concurrencyResponse.ReservedConcurrentExecutions ?? null,
    alarms,
  };
}

export async function getLastThreeMonths(FunctionName,region){
  return getLambdaRawMetrics(FunctionName,region,10 * TIME_UNITS["hours"], 3 * TIME_UNITS["months"]);
}

export async function getLast2Weeks(FunctionName,region){
  return getLambdaRawMetrics(FunctionName,region,8 * TIME_UNITS["minute"], 2 * TIME_UNITS["weeks"]);
}

export async function getThrottleAlarm(alarmName, region) {
  const cw = new CloudWatchClient({ region });

  const { MetricAlarms } = await cw.send(new DescribeAlarmsCommand({ AlarmNames: [alarmName] }));
  if (!MetricAlarms?.length) throw new Error(`Alarm not found: ${alarmName}`);

  const alarm          = MetricAlarms[0];
  const period_seconds = alarm.Period;
  const lambdaName     = alarm.Dimensions?.find(d => d.Name === "FunctionName")?.Value;
  if (!lambdaName) throw new Error(`Alarm "${alarmName}" has no FunctionName dimension`);

  const endTime   = new Date();
  const startTime = new Date(endTime.getTime() - 3 * TIME_UNITS["months"] * 1000);

  const [datapointsAlarm, datapointsWeekly] = await Promise.all([
    fetchMetric({ lambdaName, region, metricName: "Throttles", statistic: "Sum", startTime, endTime, period_seconds }),
    fetchMetric({ lambdaName, region, metricName: "Throttles", statistic: "Sum", startTime, endTime, period_seconds: 7 * TIME_UNITS["days"] }),
  ]);

  const throttlesAlarms       = datapointsAlarm
    .filter(dp => dp.value > 0)
    .map(dp => ({ date: dp.timestamp, value: dp.value }));

  const throttlesWeekly = datapointsWeekly
    .map(dp => ({ date: dp.timestamp, value: dp.value }));

  return {
    throttlesAlarms,
    throttlesWeekly,
  };
}

export async function getMaxInvocationsPerSecondLast2Weeks(lambdaName, region, period_seconds) {
  const endTime   = new Date();
  const startTime = new Date(endTime.getTime() - 2 * TIME_UNITS["weeks"] * 1000);

  const datapoints = await fetchMetric({
    lambdaName, region,
    metricName: "Invocations",
    statistic:  "Sum",
    startTime,
    endTime,
    period_seconds,
  });

  if (datapoints.length === 0) {
    return { maxInvocationsPerSecond: 0, timestamp: null };
  }

  const best = datapoints.reduce((max, dp) => {
    const rate = dp.value / period_seconds;
    return rate > max.rate ? { rate, timestamp: dp.timestamp } : max;
  }, { rate: -Infinity, timestamp: null });

  return {
    maxInvocationsPerSecond: best.rate,
    timestamp: best.timestamp,
  };
}