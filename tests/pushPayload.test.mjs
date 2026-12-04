import assert from 'node:assert/strict';
import test from 'node:test';
import { pushNotificationId } from '../src/pushPayload.ts';

test('accepts only a Workspace notification UUID from the APNs response', () => {
  const id = '2A5AF817-E451-4535-888A-22F812B8679D';
  assert.equal(pushNotificationId({ workspaceNotificationId: id }), id.toLowerCase());
  assert.equal(pushNotificationId({ workspaceNotificationId: 'https://example.org' }), undefined);
  assert.equal(pushNotificationId({ entityId: id }), undefined);
  assert.equal(pushNotificationId({ workspaceNotificationId: id + '/approve' }), undefined);
  assert.equal(pushNotificationId(null), undefined);
});
