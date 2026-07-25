import { getLastThreeMonths, getLast2Weeks,getMaxInvocationsPerSecondLast2Weeks,getThrottleAlarm,getLambdaProperties} from './lambdaRawMetrics.js';

//console.log(await getLast2Weeks("production-lambda-recording-status-notifications","us-west-2"));
//console.log(await getMaxInvocationsPerSecondLast2Weeks("production-au-lambda-recording-status-notifications","ap-southeast-2",60));
//console.log(await getMaxInvocationsPerSecondLast2Weeks("production-lambda-recording-status-notifications","us-west-2",60));
console.log(await getThrottleAlarm("production-uk-throttle-lambda-mcr-update-pbx-calls-state-concurrent-execution","eu-west-2"));
//console.log(await getLambdaProperties("production-lambda-recording-status-notifications","Throttles","us-west-2"));