import test from 'node:test';
import assert from 'node:assert/strict';
import {operationalReport, slowRequest} from '../src/monitoring.js';

test('monitoring flags loss of service, storage pressure and manual reviews separately',()=>{
  const counts={submission_review:0,refund_review:1,import_review:0};
  assert.deepEqual(operationalReport(counts,true,1700).attention,['refund_review']);
  assert.deepEqual(operationalReport(null,false,500).attention,['http','disk','database']);
  assert.deepEqual(operationalReport({refund_review:0},true,1024).attention,[]);
});

test('slow logs include route templates only and allow intentional long polling',()=>{
  const request={id:'req-1',method:'POST',url:'/api/admin/private/orders?phone=secret',
    body:{phone:'secret'},headers:{cookie:'secret'},routeOptions:{url:'/api/admin/:tenant/orders'}};
  const reply={statusCode:200,elapsedTime:2140.3};
  assert.deepEqual(slowRequest(request,reply),{event:'slow_request',route:'/api/admin/:tenant/orders',
    method:'POST',status:200,durationMs:2140,requestId:'req-1'});
  assert.equal(slowRequest(request,{...reply,elapsedTime:50}),undefined);
  assert.equal(slowRequest(request,{...reply,statusCode:500}),undefined);
  request.routeOptions.url='/api/public/:tenant/orders/active';
  assert.equal(slowRequest(request,{...reply,elapsedTime:18500}),undefined);
  assert.equal(slowRequest(request,{...reply,elapsedTime:24000}).durationMs,24000);
});
