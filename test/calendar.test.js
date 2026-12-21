import test from 'node:test';
import assert from 'node:assert/strict';
import {parseCalendarTime,parseBlsCalendar,fedSchedule,createCalendar} from '../engines/calendar.js';
const H=3600000,T=Date.UTC(2027,0,8,13,5);
const evt=(summary,start,extra='')=>'BEGIN:VEVENT\r\nSUMMARY:'+summary+'\r\n'+start+'\r\n'+extra+'END:VEVENT\r\n';
const ics=(...events)=>'BEGIN:VCALENDAR\r\nVERSION:2.0\r\n'+events.join('')+'END:VCALENDAR\r\n';
const raw=ics(evt('Employment Situation for December 2026','DTSTART;TZID=America/New_York:20270108T083000'),evt('Consumer Price Index for December 2026','DTSTART:20270112T133000Z'),evt('Other event','DTSTART:20270108T140000Z'));
test('calendar parses explicit Eastern/UTC times including winter/summer DST; rejects ambiguous dates',()=>{
 assert.equal(parseCalendarTime('20270108T083000','TZID=America/New_York'),Date.UTC(2027,0,8,13,30));
 assert.equal(parseCalendarTime('20270708T083000','TZID=US/Eastern'),Date.UTC(2027,6,8,12,30));
 assert.equal(parseCalendarTime('20270108T133000Z'),Date.UTC(2027,0,8,13,30));
 assert.equal(parseCalendarTime('20270314T023000','TZID=America/New_York'),null);
 assert.equal(parseCalendarTime('20271107T013000','TZID=America/New_York'),null);
 assert.equal(parseCalendarTime('20270230T083000Z'),null);
 assert.equal(parseCalendarTime('20270108T083000'),null);
 assert.equal(parseCalendarTime('20270108'),null);
});
test('calendar extracts only covered releases, deduplicates and skips cancellation/recurrence',()=>{
 assert.deepEqual(parseBlsCalendar(raw).map(e=>e.kind),['EMPLOYMENT','CPI']);
 const duplicate=evt('Consumer Price Index for December 2026','DTSTART:20270112T133000Z');
 const cancel=evt('Producer Price Index','DTSTART:20270112T133000Z','STATUS:CANCELLED\r\n');
 const recur=evt('Producer Price Index','DTSTART:20270112T133000Z','RRULE:FREQ=MONTHLY\r\n');
 assert.equal(parseBlsCalendar(ics(duplicate,duplicate,cancel,recur)).length,1);
 assert.throws(()=>parseBlsCalendar(ics(duplicate,duplicate.replace('END:VEVENT','STATUS:CANCELLED\r\nEND:VEVENT'))));
 const declared=ics(evt('Consumer Price Index','DTSTART:20270112T083000')).replace('VERSION:2.0','VERSION:2.0\r\nX-WR-TIMEZONE:America/New_York');assert.equal(parseBlsCalendar(declared)[0].at,Date.UTC(2027,0,12,13,30));
 assert.throws(()=>parseBlsCalendar('<html>error</html>'));assert.throws(()=>parseBlsCalendar(ics(cancel)));
});
test('FOMC is date-only tentative reference; October strategy meeting not policy decision',()=>{
 const events=fedSchedule(Date.UTC(2027,8,1));const oct=events.find(e=>e.date==='2027-10-27');
 assert.ok(oct);assert.match(oct.title,/jo vendim/);assert.equal(oct.at,undefined);assert.equal(oct.status,'TENTATIVE_REFERENCE');
});
test('calendar shared cache, 30m reminders, failure and expiry suppress unverified alerts',async()=>{
 let now=T,calls=0,fail=false;const c=createCalendar({clock:()=>now,fetchText:async()=>{calls++;if(fail)throw Error('Unavailable');return raw}});
 assert.equal(c.view().status,'STARTING');assert.deepEqual(c.reminders(now),[]);
 const v=await c.refresh();assert.equal(v.status,'AVAILABLE');assert.equal(v.alerts.length,1);
 const reminders=c.reminders(now);assert.equal(reminders.length,1);assert.equal(reminders[0].kind,'news');assert.ok(reminders[0].due<=now);
 await c.refresh();assert.equal(calls,1);assert.deepEqual(c.reminders(now+30*60000),[]);
 now+=7*H;assert.equal(c.view().status,'STALE');assert.equal(c.reminders(now).length,0);
 fail=true;await c.refresh();assert.equal(c.view().status,'UNAVAILABLE');assert.equal(c.view().events.length,0);
 const disabled=createCalendar({external:false,fetchText:()=>{throw Error('must not call')}});assert.equal((await disabled.refresh()).status,'DISABLED');
});
