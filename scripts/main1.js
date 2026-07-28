import { getLastThreeMonths, getLast2Weeks,getMaxInvocationsPerSecondLast2Weeks,getThrottleAlarm,getLambdaProperties} from './lambdaRawMetrics.js';

//console.log(await getLast2Weeks("production-lambda-recording-status-notifications","us-west-2"));
//console.log(await getMaxInvocationsPerSecondLast2Weeks("production-au-lambda-recording-status-notifications","ap-southeast-2",60));
//console.log(await getMaxInvocationsPerSecondLast2Weeks("production-lambda-recording-status-notifications","us-west-2",60));
console.log(await getThrottleAlarm("production-za-warning-lambda-mcr-recorder-voice-recording-updates-concurrent-execution","af-south-1"));
//console.log(await getLambdaProperties("production-lambda-recording-status-notifications","Throttles","us-west-2"));