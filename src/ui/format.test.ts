// Plan dates as the §7 sketches show them: "Wed 16 Sep".
import {
  backupSummaryText,
  formatClock,
  formatDay,
  formatDayOfMonth,
  formatMonth,
  formatSetCount,
  formatTime,
  formatVolume,
  formatWeekRange,
  localDayOf,
  spokenClock,
  spokenDay,
  spokenWeekRange,
} from './format';

describe('formatDay', () => {
  it.each([
    ['2026-09-16', 'Wed 16 Sep'],
    ['2026-09-13', 'Sun 13 Sep'],
    ['2027-01-01', 'Fri 1 Jan'],
    ['2028-02-29', 'Tue 29 Feb'],
  ])('%s → %s', (date, shown) => {
    expect(formatDay(date)).toBe(shown);
  });

  it('drops the month in a week list', () => {
    expect(formatDayOfMonth('2026-09-16')).toBe('Wed 16');
  });

  it('spells it out for screen readers', () => {
    expect(spokenDay('2026-09-16')).toBe('Wednesday 16 September');
  });
});

describe('formatWeekRange and spokenWeekRange (§7.3)', () => {
  it.each([
    ['within a month', '2026-09-14', '2026-09-20', '14–20 Sep', '14 to 20 September'],
    ['across a month', '2026-09-28', '2026-10-04', '28 Sep – 4 Oct', '28 September to 4 October'],
    [
      'across a year',
      '2026-12-28',
      '2027-01-03',
      '28 Dec 2026 – 3 Jan 2027',
      '28 December 2026 to 3 January 2027',
    ],
  ])('%s', (_, start, end, shown, spoken) => {
    expect(formatWeekRange(start, end)).toBe(shown);
    expect(spokenWeekRange(start, end)).toBe(spoken);
  });
});

describe('formatClock and spokenClock (§7.6)', () => {
  it.each([
    [0, '0:00', '0 seconds'],
    [45, '0:45', '45 seconds'],
    [60, '1:00', '1 minute'],
    [102, '1:42', '1 minute 42 seconds'],
    [1453, '24:13', '24 minutes 13 seconds'],
    [3725, '1:02:05', '1 hour 2 minutes 5 seconds'],
    [-3, '0:00', '0 seconds'],
  ])('%s s → %s, "%s"', (sec, shown, spoken) => {
    expect(formatClock(sec)).toBe(shown);
    expect(spokenClock(sec)).toBe(spoken);
  });
});

describe('formatVolume (§7.7)', () => {
  it('rounds the §7.7 example, 6,062.5 kg, to "6,063 kg"', () => {
    expect(formatVolume(6062.5, 'kg')).toEqual({ shown: '6,063 kg', spoken: '6063 kilograms' });
  });

  it('shows lb users pounds', () => {
    // 1,000 kg = 2,204.62 lb
    expect(formatVolume(1000, 'lb')).toEqual({ shown: '2,205 lb', spoken: '2205 pounds' });
    expect(formatVolume(0, 'kg').shown).toBe('0 kg');
  });
});

describe('formatTime (§7.2)', () => {
  it('shows an event time in the local zone, 24-hour', () => {
    // Built in local time, so the test holds in every CI time zone (§9.4).
    expect(formatTime(new Date(2026, 8, 14, 18, 2).toISOString())).toBe('18:02');
    expect(formatTime(new Date(2026, 8, 14, 7, 30).toISOString())).toBe('07:30');
  });
});

describe('formatMonth and localDayOf (§7.11, §7.12)', () => {
  it('heads a History month', () => {
    expect(formatMonth('2026-09')).toBe('September 2026');
    expect(formatMonth('2027-01')).toBe('January 2027');
  });

  it('dates an event by the local day it happened on, in every CI zone', () => {
    // Built from local parts, so it's the 16th wherever the test runs.
    expect(localDayOf(new Date(2026, 8, 16, 0, 5).toISOString())).toBe('2026-09-16');
    expect(localDayOf(new Date(2026, 8, 16, 23, 55).toISOString())).toBe('2026-09-16');
  });
});

describe('formatSetCount (FR-9.8)', () => {
  it('says "1 set" and "16 sets"', () => {
    expect(formatSetCount(1)).toBe('1 set');
    expect(formatSetCount(16)).toBe('16 sets');
    expect(formatSetCount(0)).toBe('0 sets');
  });
});

describe('backupSummaryText (DESIGN §5)', () => {
  it.each([
    [
      { plans: 3, sessions: 142, lastSession: '2026-09-12' },
      '3 plans, 142 sessions, last session Sat 12 Sep 2026',
    ],
    [
      { plans: 1, sessions: 1, lastSession: '2026-09-12' },
      '1 plan, 1 session, last session Sat 12 Sep 2026',
    ],
    [{ plans: 0, sessions: 0, lastSession: null }, '0 plans, 0 sessions'],
  ])('%j', (summary, text) => {
    expect(backupSummaryText(summary)).toBe(text);
  });
});
