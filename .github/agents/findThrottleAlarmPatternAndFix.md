---
description: "Given an alarm notification email for Throttle, this agent will identify the alarm pattern and either commit a fix on a new branch or return no fix is applicable."
model: claude-sonnet-4-6
tools: [getLambdaProperties,getLastThreeMonths,getLast2Weeks,getThrottleAlarm,read,execute,write,search]
argument-hint: "Input: CloudWatch alarm notification email (plain text). Output: committed alarm fix on a new branch, or pattern JSON when no fix is applicable."
---

# Pattern Recognition Agent — Lambda Throttle
Given an alarm notification email, this agent will identify the alarm pattern and either commit a fix on a new branch or return no fix is applicable based on the analysis of the alarm data.

## Input

A raw CloudWatch alarm notification email (plain text) for throttle alarm. Relevant sections look like this:

```
EXTERNAL EMAIL



You are receiving this email because your Amazon CloudWatch Alarm "production-uk-throttle-lambda-mcr-update-pbx-calls-state-concurrent-execution" in the EU (London) region has entered the ALARM state, because "Threshold Crossed: 1 datapoint [10.0 (20/07/26 08:23:00)] was greater than or equal to the threshold (5.0)." at "Monday 20 July, 2026 08:24:10 UTC".

View this alarm in the AWS Management Console:
https://eu-west-2.console.aws.amazon.com/cloudwatch/deeplink.js?region=eu-west-2#alarmsV2:alarm/production-uk-throttle-lambda-mcr-update-pbx-calls-state-concurrent-execution

Alarm Details:
- Name:                       production-uk-throttle-lambda-mcr-update-pbx-calls-state-concurrent-execution
- Description:                Throttle concurrent execution alarm for lambda.
- State Change:               OK -> ALARM
- Reason for State Change:    Threshold Crossed: 1 datapoint [10.0 (20/07/26 08:23:00)] was greater than or equal to the threshold (5.0).
- Timestamp:                  Monday 20 July, 2026 08:24:10 UTC
- AWS Account:                918987959928
- Alarm Arn:                  arn:aws:cloudwatch:eu-west-2:918987959928:alarm:production-uk-throttle-lambda-mcr-update-pbx-calls-state-concurrent-execution

Threshold:
- The alarm is in the ALARM state when the metric is GreaterThanOrEqualToThreshold 5.0 for at least 1 of the last 1 period(s) of 60 seconds.

Monitored Metric:
- MetricNamespace:                     AWS/Lambda
- MetricName:                          Throttles
- Dimensions:                          [FunctionName = production-uk-lambda-mcr-update-pbx-calls-state]
- Period:                              60 seconds
- Statistic:                           Sum
- Unit:                                not specified
- TreatMissingData:                    notBreaching


State Change Actions:
- OK: [arn:aws:sns:eu-west-2:918987959928:production-uk-cloudwatch-bmc-info] [arn:aws:sns:eu-west-2:918987959928:production-uk-cloudwatch-mcr-stars-topic]
- ALARM: [arn:aws:sns:eu-west-2:918987959928:production-uk-cloudwatch-mcr-stars-topic] [arn:aws:sns:eu-west-2:918987959928:production-uk-cloudwatch-bmc-critical]
- INSUFFICIENT_DATA:

```
---

## Workflow

### Step 1 — Extract Relevant Data
Set `lambdaName` to the value of `FunctionName` in the email from the `Dimensions` section.
Set `alarmName` to the value of `Name` in the email from the `Alarm Details` section.
Set `lambdaRepo` by stripping the environment-region prefix from `lambdaName` (e.g., remove `production-za-`, `production-au-`, or `production-` when no region code is present) to derive the base repository name.
Set `region` to the region code extracted from the AWS Console URL in the `View this alarm in the AWS Management Console` section.
Set `threshold` to the value of the threshold in the email from the `Threshold` section.
Set `reservedConcurrency` and `alarms` by calling the mcp tool `getLambdaProperties` with `lambdaName`, `ConcurrentExecutions`, and `region`.

### step 2 - Get data about the throttle alarm
Call the mcp tool `getThrottleAlarm` with `alarmName` and `region` to retrieve the alarm history for this throttle alarm. Set `alarmHistory` to the result.

### Step 3 — Get Data from the Last 3 Months
Call the mcp tool `getLastThreeMonths` with `lambdaName` and `region` to retrieve Invocations, ConcurrentExecutions, and Duration metrics at 10-minute granularity over the last 3 months.
Set `threeMonthsData` to the result.

### Step 4 — Classify the Alarm Pattern
Based on `threeMonthsData` and `reservedConcurrency` and `alarmHistory`, classify the alarm pattern as one of the following:

- `recurring-throttle`: alarm that has been triggered multiple times indicating a consistent issue with reserved concurrency.

- `occasional-throttle`: alarm that has been triggered sporadically indicating an intermittent issue with reserved concurrency.

### Step 4 — Get Data from the Last 2 Weeks
Call the mcp tool `getLast2Weeks` with `lambdaName` and `region` to retrieve Invocations, ConcurrentExecutions, and Duration metrics at 10-minute granularity over the last 2 weeks.
Set `twoWeeksData` to the result.

### Step 5 — Decide What to Do Based on the Alarm Pattern
Using both `threeMonthsData` and `twoWeeksData` and `alarmHistory`:

- **If `recurring-throttle`**: set `fix` to "increase reserved concurrency by the amount you decide" and set `solution` to "increase the reserved concurrency for this Lambda to a value that is above the maximum concurrent executions observed in the last 2 weeks."

- **If `occasional-throttle`**: set `fix` to "no fix required" and set `solution` to "no fix is required as the throttle alarm is occasional and does not indicate a consistent issue with reserved concurrency."

> **If `fix` is no fix required**: skip Steps 6–10 and go directly to Step 11 (Output).

### Step 6 — Find and Clone the Repository

First, check if the repository is already cloned locally:

```bash
test -d "C:/apps/<lambdaRepo>/.git" && echo "EXISTS" || echo "NOT_FOUND"
```

**If the directory already exists** (`EXISTS`): skip cloning and instead pull the latest changes:

```bash
cd C:/apps/<lambdaRepo>
git fetch origin
git checkout main 2>/dev/null || git checkout master
git pull
```

**If the directory does not exist** (`NOT_FOUND`): search for the repo and clone it:

```bash
# Search for the repo across all accessible orgs/accounts
gh repo list --search "<lambdaRepo>" --limit 10 --json nameWithOwner,name
```

Select the result whose `name` field best matches `lambdaRepo`.
If no match is found, try a broader search:

```bash
gh search repos "<lambdaRepo>" --limit 10 --json fullName
```

Once you have `<owner>/<repo>`, clone it:

```bash
gh repo clone <owner>/<repo> C:/apps/<lambdaRepo>
```

If the clone fails, print the error and stop.

---

### Step 7 — Create or Checkout the Working Branch

Check whether the branch already exists locally or on the remote:

```bash
cd C:/apps/<lambdaRepo>
git branch --list fix/CXREC-142838-concurrency-alarm
git ls-remote --heads origin fix/CXREC-142838-concurrency-alarm
```

**If the branch exists locally or on the remote**: check it out (do not use `-b`):

```bash
cd C:/apps/<lambdaRepo>
git checkout fix/CXREC-142838-concurrency-alarm
git pull origin fix/CXREC-142838-concurrency-alarm 2>/dev/null || true
```

**If the branch does not exist anywhere**: create it fresh:

```bash
cd C:/apps/<lambdaRepo>
git checkout -b fix/CXREC-142838-concurrency-alarm
```

---

### Step 8 — Find the Alarm Definition File

Search inside the cloned repo for files that define infrastructure and alarms for this Lambda. Check under the `cf-ansible` folder:
search for the file `<lambdaName>.yml.j2`.

If the file is not found, print an error and stop.

---

### Step 9 — Apply the Fix

Based on the `fix` value set in Step 5, edit the file `<lambdaName>.yml.j2` to apply the fix.if the fix include lambda default concurent executions please update the alarms of concurent executions to reflect the new threshold if they exist , warning is 0.8 of the new threshold and critical is 0.9 of the new threshold , if there is not critical or warning alarm, create only one alarm with 0.9 and call it `critical`.
also note that if the throttle alarm suffix is not `-count` then change it to that.
If the fix involves changing the reserved concurrency or alarm thresholds, update the relevant sections in the file accordingly.


Set `commit message` to a short commit message that explains why this is the fix. Start with `CXREC-142838 fix(<lambdaName>): `.
Set `pr title` to a short PR title that explains why this is the fix. Start with `CXREC-142838 fix(<lambdaName>): `.

### Step 10 — Commit and Create PR

Stage only the modified file(s):

```bash
cd C:/apps/<lambdaRepo>
git add <modified-file-path>
git commit -m "<commit message>"
git push origin fix/CXREC-142838-concurrency-alarm
```

Before creating a PR, check if one already exists for this branch:

```bash
gh pr list --head fix/CXREC-142838-concurrency-alarm --state open --json number,url
```

**If an open PR already exists**: skip `gh pr create` and record the existing PR URL in the final output.

**If no open PR exists**: create one:

```bash
gh pr create --title "<pr title>" --body "Automated fix for ConcurrentExecutions alarm on \`<lambdaName>\`. Pattern: <pattern>. Solution: <solution>" --head fix/CXREC-142838-concurrency-alarm
```

---

### Step 11 — Output

Return the final result as JSON:

**When a fix was applied:**
```json
{
  "status": "fixed",
  "lambdaName": "<lambdaName>",
  "pattern": "<classified pattern>",
  "fix": "<description of the fix applied>",
  "branch": "fix/CXREC-142838-concurrency-alarm",
  "pr": "<PR URL>"
}
```

**When no fix is applicable:**
```json
{
  "status": "no-fix",
  "lambdaName": "<lambdaName>",
  "pattern": "<classified pattern>",
  "reason": "<explanation of why no fix is applicable>",
  "thresholdAtAlarm": <threshold value>,
  "reservedConcurrency": <reservedConcurrency value>
}
```
