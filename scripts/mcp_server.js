import { createInterface } from "readline";
import { getLastThreeMonths, getLast2Weeks, getLambdaProperties, getThrottleAlarm } from "./lambdaRawMetrics.js";

const rl = createInterface({ input: process.stdin, terminal: false });

function send(msg) {
  process.stdout.write(JSON.stringify(msg) + "\n");
}

rl.on("line", async (line) => {
  let msg;
  try {
    msg = JSON.parse(line.trim());
  } catch {
    return;
  }

  // Notifications have no id — no response needed
  if (msg.id === undefined) return;

  if (msg.method === "initialize") {
    send({
      jsonrpc: "2.0",
      id: msg.id,
      result: {
        protocolVersion: "2024-11-05",
        capabilities: { tools: {} },
        serverInfo: { name: "concurrency-alarm", version: "1.0.0" },
      },
    });
  } else if (msg.method === "tools/list") {
    send({
      jsonrpc: "2.0",
      id: msg.id,
      result: {
        tools: [
          {
            name: "getLastThreeMonths",
            description:
              "Fetches Lambda CloudWatch metrics (Invocations, ConcurrentExecutions, Duration avg/max) for the last 6 months at 10-minute granularity.",
            inputSchema: {
              type: "object",
              properties: {
                FunctionName: {
                  type: "string",
                  description: "Lambda function name",
                },
                region: {
                  type: "string",
                  description: "AWS region (e.g. 'eu-west-1')",
                },
              },
              required: ["FunctionName", "region"],
            },
          },
          {
            name: "getLast2Weeks",
            description:
              "Fetches Lambda CloudWatch metrics (Invocations, ConcurrentExecutions, Duration avg/max) for the last 2 weeks at 1-hour granularity.",
            inputSchema: {
              type: "object",
              properties: {
                FunctionName: {
                  type: "string",
                  description: "Lambda function name",
                },
                region: {
                  type: "string",
                  description: "AWS region (e.g. 'eu-west-1')",
                },
              },
              required: ["FunctionName", "region"],
            },
          },
          {
            name: "getLambdaProperties",
            description:
              "Fetches the reserved concurrency and all CloudWatch alarms for a Lambda function and metric.",
            inputSchema: {
              type: "object",
              properties: {
                FunctionName: {
                  type: "string",
                  description: "Lambda function name",
                },
                metricName: {
                  type: "string",
                  description: "CloudWatch metric name (e.g. 'ConcurrentExecutions', 'Throttles')",
                },
                region: {
                  type: "string",
                  description: "AWS region (e.g. 'eu-west-1')",
                },
              },
              required: ["FunctionName", "metricName", "region"],
            },
          },
          {
            name: "getThrottleAlarm",
            description:
              "Looks up a CloudWatch alarm by name, derives the Lambda function and period from it, then returns alarm-period throttle triggers and a separate 7-day aggregated throttle array.",
            inputSchema: {
              type: "object",
              properties: {
                alarmName: {
                  type: "string",
                  description: "CloudWatch alarm name",
                },
                region: {
                  type: "string",
                  description: "AWS region (e.g. 'eu-west-1')",
                },
              },
              required: ["alarmName", "region"],
            },
          },
        ],
      },
    });
  } else if (msg.method === "tools/call") {
    if (msg.params?.name === "getLastThreeMonths") {
      try {
        const { FunctionName, region } = msg.params.arguments;
        const result = await getLastThreeMonths(FunctionName, region);
        send({
          jsonrpc: "2.0",
          id: msg.id,
          result: {
            content: [{ type: "text", text: JSON.stringify(result) }],
          },
        });
      } catch (err) {
        send({
          jsonrpc: "2.0",
          id: msg.id,
          result: {
            content: [{ type: "text", text: JSON.stringify({ error: err.message }) }],
            isError: true,
          },
        });
      }
    } else if (msg.params?.name === "getLast2Weeks") {
      try {
        const { FunctionName, region } = msg.params.arguments;
        const result = await getLast2Weeks(FunctionName, region);
        send({
          jsonrpc: "2.0",
          id: msg.id,
          result: {
            content: [{ type: "text", text: JSON.stringify(result) }],
          },
        });
      } catch (err) {
        send({
          jsonrpc: "2.0",
          id: msg.id,
          result: {
            content: [{ type: "text", text: JSON.stringify({ error: err.message }) }],
            isError: true,
          },
        });
      }
    } else if (msg.params?.name === "getLambdaProperties") {
      try {
        const { FunctionName, metricName, region } = msg.params.arguments;
        const result = await getLambdaProperties(FunctionName, metricName, region);
        send({
          jsonrpc: "2.0",
          id: msg.id,
          result: {
            content: [{ type: "text", text: JSON.stringify(result) }],
          },
        });
      } catch (err) {
        send({
          jsonrpc: "2.0",
          id: msg.id,
          result: {
            content: [{ type: "text", text: JSON.stringify({ error: err.message }) }],
            isError: true,
          },
        });
      }
    } else if (msg.params?.name === "getThrottleAlarm") {
      try {
        const { alarmName, region } = msg.params.arguments;
        const result = await getThrottleAlarm(alarmName, region);
        send({
          jsonrpc: "2.0",
          id: msg.id,
          result: {
            content: [{ type: "text", text: JSON.stringify(result) }],
          },
        });
      } catch (err) {
        send({
          jsonrpc: "2.0",
          id: msg.id,
          result: {
            content: [{ type: "text", text: JSON.stringify({ error: err.message }) }],
            isError: true,
          },
        });
      }
    } else {
      send({
        jsonrpc: "2.0",
        id: msg.id,
        error: { code: -32601, message: `Unknown tool: ${msg.params?.name}` },
      });
    }
  }
});
