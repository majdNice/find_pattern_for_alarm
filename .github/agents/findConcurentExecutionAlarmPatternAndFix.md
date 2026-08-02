---
description: "Given an alarm notification email for concurrent execution, this agent will identify the alarm pattern and either commit a fix on a new branch or return no fix is applicable."
model: claude-sonnet-4-6
tools: [getLambdaProperties,getLastThreeMonths,getLast2Weeks,read,execute,write,search]
argument-hint: "Input: CloudWatch alarm notification email (plain text). Output: committed alarm fix on a new branch, or pattern JSON when no fix is applicable."
---

# Pattern Recognition Agent — Lambda Concurrency and number of invocations
Given an alarm notification email, this agent will identify the alarm pattern and either commit a fix on a new branch or return no fix is applicable based on the analysis of the alarm data.
Your task is not always to prevent the alarm from happening; sometimes the alarm indicates an issue we want to be aware of it.

## Input

A raw CloudWatch alarm notification email (plain text) for concurrent execution alarm. Relevant sections look like this:

```
EXTERNAL EMAIL



You are receiving this email because your Amazon CloudWatch Alarm "production-za-warning-lambda-cxrec-im-recording-updates-concurrent-execution" in the Africa (Cape Town) region has entered the ALARM state, because "Threshold Crossed: 1 datapoint [47.0 (10/07/26 13:12:00)] was greater than or equal to the threshold (38.0)." at "Friday 10 July, 2026 13:13:06 UTC".

View this alarm in the AWS Management Console:
https://af-south-1.console.aws.amazon.com/cloudwatch/deeplink.js?region=af-south-1#alarmsV2:alarm/production-za-warning-lambda-cxrec-im-recording-updates-concurrent-execution

Alarm Details:
- Name:                       production-za-warning-lambda-cxrec-im-recording-updates-concurrent-execution
- Description:                Warning concurrent execution alarm for default lambda.
- State Change:               OK -> ALARM
- Reason for State Change:    Threshold Crossed: 1 datapoint [47.0 (10/07/26 13:12:00)] was greater than or equal to the threshold (38.0).
- Timestamp:                  Friday 10 July, 2026 13:13:06 UTC
- AWS Account:                529088275443
- Alarm Arn:                  arn:aws:cloudwatch:af-south-1:529088275443:alarm:production-za-warning-lambda-cxrec-im-recording-updates-concurrent-execution

Threshold:
- The alarm is in the ALARM state when the metric is GreaterThanOrEqualToThreshold 38.0 for at least 1 of the last 1 period(s) of 60 seconds.

Monitored Metric:
- MetricNamespace:                     AWS/Lambda
- MetricName:                          ConcurrentExecutions
- Dimensions:                          [FunctionName = production-za-lambda-cxrec-im-recording-updates]
- Period:                              60 seconds
- Statistic:                           Maximum
- Unit:                                not specified
- TreatMissingData:                    notBreaching


State Change Actions:
- OK: [arn:aws:sns:af-south-1:529088275443:production-za-cloudwatch-mcr-stars-topic]
- ALARM: [arn:aws:sns:af-south-1:529088275443:production-za-cloudwatch-mcr-stars-topic]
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

### Step 2 — Get Data from the Last 3 Months
Call the mcp tool `getLastThreeMonths` with `lambdaName` and `region` to retrieve Invocations, ConcurrentExecutions, and Duration metrics at 10-minute granularity over the last 3 months.
Set `threeMonthsData` to the result.

### Step 3 — Classify the Alarm Pattern
Based on `threeMonthsData` and `reservedConcurrency`, classify the alarm pattern as one of the following please go over all of them carefully and make sure you understand the differences between them and pick the most appropriate one:

- `trend-max`: the metric hits the `reservedConcurrency` over a longer period of time consistently which means the lambda is consistently operating at its maximum capacity.

- `spike-max-with-alarm`: a sudden increase in the metric value that reaches `reservedConcurrency` for a short period of time and gets back to normal but also the alarm triggers consistently.

- `spike-max`: a sudden increase in the metric value that reaches `reservedConcurrency` for a short period of time and gets back to normal.

- `trend-alarm`: the metric hits the threshold over a longer period of time consistently which means the lambda is consistently operating above the alarm threshold.

- `occasion-alarm`: the metric periodically exceeds the threshold but not consistently, indicating occasional spikes.

### Step 4 — Get Data from the Last 2 Weeks
Call the mcp tool `getLast2Weeks` with `lambdaName` and `region` to retrieve Invocations, ConcurrentExecutions, and Duration metrics at 10-minute granularity over the last 2 weeks.
Set `twoWeeksData` to the result.

### Step 5 — Decide What to Do Based on the Alarm Pattern
Using both `threeMonthsData` and `twoWeeksData`:
- `trend-max`: set `fix` to increase the lambda reserved concurrency by a calculated amount based on the growth rate of invocations and duration over the last 3 months. Update the concurrent execution alarms accordingly (warning at 80% of the new value, critical at 90%). If the alarms do not exist, add them.

- `spike-max-with-alarm`: set `fix` to increase the lambda alarm threshold for `alarmName` only, by the amount you see fit. Keep the new threshold at a reasonable distance below the default reserved concurrency and if there is alarm that is bigger than the current alarm change the other alarm if needed like warning and critical if the current alarm is warning and it needs a increase in thereshold and the new value is bigger than the critical alarm adjust the critical alarm also.

- `spike-max`: if the spike is a one-time event, set `fix` to no fix required needs a dev review.

- `trend-alarm`: set `fix` to increase the threshold for `alarmName` only, by the amount you see fit. Keep the new threshold at a reasonable distance below the default reserved concurrency and if there is alarm that is bigger than the current alarm change the other alarm if needed like warning and critical if the current alarm is warning and it needs a increase in thereshold and the new value is bigger than the critical alarm adjust the critical alarm also. .

- `occasion-alarm`: set `fix` to no fix required.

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

Based on the `fix` value set in Step 5, edit the file `<lambdaName>.yml.j2` to apply the fix. If the fix involves changing the reserved concurrency or alarm thresholds, update the relevant sections in the file accordingly.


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
