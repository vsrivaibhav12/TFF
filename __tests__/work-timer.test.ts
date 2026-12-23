import { describe, it } from 'node:test';
import assert from 'node:assert';
import { elapsedSeconds, formatClock, IDLE, MAX_SECONDS, minutesToLog, parseTimer, pauseTimer, startTimer, stopPlan } from '@/lib/timer/timer-state';

describe('work timer', () => {
  it('counts by the clock and keeps time across pauses', () => {
    let t = startTimer(IDLE, 1_000, 'task');
    assert.equal(elapsedSeconds(t, 61_500), 60);
    t = pauseTimer(t, 61_500);
    assert.equal(elapsedSeconds(t, 9_999_999), 60);
    t = startTimer(t, 100_000, 'other');
    assert.equal(elapsedSeconds(t, 130_000), 90);
    assert.equal(t.taskId, 'task', 'resuming keeps the task');
  });
  it('remembers when it was paused, so time logged the next morning keeps its day', () => {
    const t = pauseTimer(startTimer(IDLE, 0, 'a'), 90_000);
    assert.equal(t.pausedAt, 90_000);
    assert.equal(pauseTimer(t, 80_000_000), t, 'stopping a paused timer changes nothing');
    assert.equal(parseTimer(JSON.stringify(t)).pausedAt, 90_000);
    assert.equal(startTimer(t, 100_000, null).pausedAt, null);
  });
  it('starting twice changes nothing, and a clock set back never gives negative time', () => {
    const t = startTimer(IDLE, 5_000, null);
    assert.equal(startTimer(t, 90_000, 'x'), t);
    assert.equal(elapsedSeconds(t, 0), 0);
  });
  it('reads what the earlier version saved, and survives rubbish', () => {
    assert.deepEqual(parseTimer('{"isRunning":true,"seconds":30,"startedAt":5000,"taskId":"a"}'), { isRunning: true, seconds: 30, startedAt: 5000, pausedAt: null, taskId: 'a' });
    for (const bad of [null, '', 'x', 'null', '[]', '{"isRunning":true}', '{"seconds":-5}']) assert.deepEqual(parseTimer(bad), IDLE, String(bad));
  });
  it('never throws away real time or logs a timer left on overnight', () => {
    assert.equal(stopPlan(59, 'a'), 'clear');
    assert.equal(stopPlan(60, 'a'), 'log');
    assert.equal(stopPlan(60, null), 'needs_task');
    assert.equal(stopPlan(MAX_SECONDS + 1, 'a'), 'too_long');
    assert.equal(minutesToLog(61), 2);
  });
  it('shows hours only when there are some', () => {
    assert.equal(formatClock(65), '01:05');
    assert.equal(formatClock(3_661), '1:01:01');
  });
});
