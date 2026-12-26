// A simulated phone for the gym-test checkpoint (docs/BUILD_PLAN.md). Real screens, view-models,
// services and a migrated in-memory database; only the router, the clock and native effects are
// faked. Each screen can be dumped as text, so a run reads like a screen-by-screen walkthrough.
//
// Import this module first in a scenario file: its jest.mock calls must run before any screen
// module loads. Set GYMSIM_OUT to a directory to write each persona's walkthrough there.
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { appendFileSync, mkdirSync, writeFileSync } from 'fs';
import { join } from 'path';
import type { ComponentType, ReactNode } from 'react';
import { StyleSheet, type ViewStyle } from 'react-native';

import type { Db } from '@/data/db';
import { liveDb, type LiveDb } from '@/data/live';
import { repositories } from '@/data/repositories';
import { DatabaseProvider } from '@/features/database';
import { reconcileNow } from '@/features/reconcile';
import { useRestTimerStore } from '@/features/restTimer';

import { openMigratedTestDb } from '../../db/betterSqlite3';

// ── Fakes ────────────────────────────────────────────────────────────────────────────────────

export const mockClock = { today: '2026-09-14', now: '2026-09-14T17:00:00.000Z' };
jest.mock('@/services/clock', () => ({
  today: () => mockClock.today,
  now: () => mockClock.now,
  localTime: () => new Date(mockClock.now).toTimeString().slice(0, 5),
}));

/** Screens showing the time re-render when the simulated clock moves. */
export const mockTicks = new Set<() => void>();
jest.mock('@/features/device', () => {
  const React = jest.requireActual('react');
  return {
    ...jest.requireActual('@/features/device'),
    useNow: () => {
      const [, force] = React.useReducer((n: number) => n + 1, 0);
      React.useEffect(() => {
        mockTicks.add(force);
        return () => void mockTicks.delete(force);
      }, []);
      return mockClock.now;
    },
  };
});

/** Launch rule 4's once-per-process flag; a cold launch resets it. */
export const mockLaunch = { reopened: false };
jest.mock('@/features/launch', () => ({
  takeLaunchReopen: () => {
    if (mockLaunch.reopened) return false;
    mockLaunch.reopened = true;
    return true;
  },
  // The root layout opens it; the simulated phone has no root layout.
  openAfterOnboarding: (href: string | null) => {
    if (href) mockNav.pending.push({ kind: 'replace', href });
  },
}));

let mockUuid = 0;
jest.mock('expo-crypto', () => ({
  randomUUID: () => `uuid-${String(++mockUuid).padStart(5, '0')}`,
}));

export const mockNav = {
  params: {} as Record<string, string>,
  pending: [] as { kind: 'push' | 'replace' | 'dismissTo' | 'back'; href?: string }[],
};
jest.mock('expo-router', () => ({
  router: {
    push: (href: string) => mockNav.pending.push({ kind: 'push', href }),
    navigate: (href: string) => mockNav.pending.push({ kind: 'push', href }),
    replace: (href: string) => mockNav.pending.push({ kind: 'replace', href }),
    dismissTo: (href: string) => mockNav.pending.push({ kind: 'dismissTo', href }),
    back: () => mockNav.pending.push({ kind: 'back' }),
    canGoBack: () => true,
  },
  useLocalSearchParams: () => mockNav.params,
}));

jest.mock('react-native-safe-area-context', () => {
  const { View } = jest.requireActual('react-native');
  return {
    SafeAreaView: View,
    useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
  };
});

export const mockNotifications = {
  scheduled: [] as { id: string; seconds?: number }[],
  granted: true,
};
jest.mock('expo-notifications', () => ({
  AndroidImportance: { DEFAULT: 3, HIGH: 4, MAX: 5 },
  SchedulableTriggerInputTypes: { DATE: 'date', TIME: 'timeInterval' },
  setNotificationHandler: () => {},
  setNotificationChannelAsync: async () => null,
  getPermissionsAsync: async () => ({ granted: mockNotifications.granted }),
  requestPermissionsAsync: async () => ({ granted: mockNotifications.granted }),
  scheduleNotificationAsync: async (req: { trigger?: { seconds?: number } }) => {
    const id = `n${mockNotifications.scheduled.length + 1}`;
    mockNotifications.scheduled.push({ id, seconds: req.trigger?.seconds });
    return id;
  },
  cancelScheduledNotificationAsync: async () => {},
  dismissAllNotificationsAsync: async () => {},
  getPresentedNotificationsAsync: async () => [],
  addNotificationReceivedListener: () => ({ remove: () => {} }),
}));
jest.mock('expo-haptics', () => ({
  ImpactFeedbackStyle: { Light: 'light' },
  NotificationFeedbackType: { Success: 'success' },
  impactAsync: async () => {},
  notificationAsync: async () => {},
}));
jest.mock('expo-keep-awake', () => ({
  activateKeepAwakeAsync: async () => {},
  deactivateKeepAwake: async () => {},
}));

/** The phone's files, and what the share sheet and file picker were given (FR-12.7). */
export const mockFiles = {
  files: new Map<string, string | Uint8Array>(),
  shared: [] as string[],
  /** The uri the file picker returns; null cancels it. */
  picks: null as string | null,
  /** The phone has run out of space. */
  full: false,
};
jest.mock('expo-file-system', () => {
  const join = (parts: (string | { uri: string })[]) =>
    parts.map((p) => (typeof p === 'string' ? p : p.uri)).join('/');
  class File {
    uri: string;
    constructor(...parts: (string | { uri: string })[]) {
      this.uri = join(parts);
    }
    get name() {
      return this.uri.split('/').at(-1)!;
    }
    get exists() {
      return mockFiles.files.has(this.uri);
    }
    create() {
      mockFiles.files.set(this.uri, '');
    }
    write(contents: string | Uint8Array) {
      if (mockFiles.full) throw new Error('No space left');
      mockFiles.files.set(this.uri, contents);
    }
    async text() {
      const contents = mockFiles.files.get(this.uri);
      if (typeof contents !== 'string') throw new Error(`No file at ${this.uri}`);
      return contents;
    }
    delete() {
      mockFiles.files.delete(this.uri);
    }
  }
  class Directory {
    uri: string;
    constructor(...parts: (string | { uri: string })[]) {
      this.uri = join(parts);
    }
    get exists() {
      return this.list().length > 0;
    }
    create() {}
    list() {
      return [...mockFiles.files.keys()]
        .filter((uri) => uri.startsWith(`${this.uri}/`))
        .map((uri) => new File(uri));
    }
  }
  return { File, Directory, Paths: { cache: 'cache', document: 'document' } };
});
jest.mock('expo-sharing', () => ({
  isAvailableAsync: async () => true,
  shareAsync: async (uri: string) => void mockFiles.shared.push(uri),
}));
jest.mock('expo-document-picker', () => ({
  getDocumentAsync: async () =>
    mockFiles.picks === null
      ? { canceled: true, assets: null }
      : { canceled: false, assets: [{ uri: mockFiles.picks }] },
}));

// ── Routes ───────────────────────────────────────────────────────────────────────────────────

/* eslint-disable @typescript-eslint/no-require-imports */
const routes: { pattern: RegExp; load: () => ComponentType; params: string[] }[] = [
  { pattern: /^\/disclaimer$/, load: () => require('../../../app/disclaimer').default, params: [] },
  { pattern: /^\/onboarding$/, load: () => require('../../../app/onboarding').default, params: [] },
  {
    pattern: /^\/(\(tabs\))?$/,
    load: () => require('../../../app/(tabs)/index').default,
    params: [],
  },
  { pattern: /^\/week$/, load: () => require('../../../app/(tabs)/week').default, params: [] },
  { pattern: /^\/plans$/, load: () => require('../../../app/(tabs)/plans').default, params: [] },
  {
    pattern: /^\/progress$/,
    load: () => require('../../../app/(tabs)/progress').default,
    params: [],
  },
  { pattern: /^\/more$/, load: () => require('../../../app/(tabs)/more').default, params: [] },
  {
    pattern: /^\/template\/([^/?]+)$/,
    load: () => require('../../../app/template/[id]').default,
    params: ['id'],
  },
  {
    pattern: /^\/plan\/([^/?]+)\/setup$/,
    load: () => require('../../../app/plan/[id]/setup').default,
    params: ['id'],
  },
  {
    pattern: /^\/plan\/([^/?]+)\/summary$/,
    load: () => require('../../../app/plan/[id]/summary').default,
    params: ['id'],
  },
  {
    pattern: /^\/review\/([^/?]+)$/,
    load: () => require('../../../app/review/[id]').default,
    params: ['id'],
  },
  {
    pattern: /^\/plan\/([^/?]+)\/builder\/([^/?]+)$/,
    load: () => require('../../../app/plan/[id]/builder/[workoutId]').default,
    params: ['id', 'workoutId'],
  },
  {
    pattern: /^\/plan\/([^/?]+)\/builder$/,
    load: () => require('../../../app/plan/[id]/builder/index').default,
    params: ['id'],
  },
  {
    pattern: /^\/plan\/([^/?]+)$/,
    load: () => require('../../../app/plan/[id]/index').default,
    params: ['id'],
  },
  {
    pattern: /^\/plan\/([^/?]+)\/overview$/,
    load: () => require('../../../app/plan/[id]/overview').default,
    params: ['id'],
  },
  {
    pattern: /^\/session\/summary\/([^/?]+)$/,
    load: () => require('../../../app/session/summary/[id]').default,
    params: ['id'],
  },
  {
    pattern: /^\/session\/([^/?]+)$/,
    load: () => require('../../../app/session/[id]').default,
    params: ['id'],
  },
  {
    pattern: /^\/workout\/([^/?]+)$/,
    load: () => require('../../../app/workout/[id]').default,
    params: ['id'],
  },
  {
    pattern: /^\/history$/,
    load: () => require('../../../app/history/index').default,
    params: [],
  },
  {
    pattern: /^\/history\/([^/?]+)$/,
    load: () => require('../../../app/history/[id]').default,
    params: ['id'],
  },
  {
    pattern: /^\/skill\/([^/?]+)$/,
    load: () => require('../../../app/skill/[id]').default,
    params: ['id'],
  },
  {
    pattern: /^\/library$/,
    load: () => require('../../../app/library/index').default,
    params: [],
  },
  {
    pattern: /^\/library\/([^/?]+)$/,
    load: () => require('../../../app/library/[id]').default,
    params: ['id'],
  },
  {
    pattern: /^\/settings$/,
    load: () => require('../../../app/settings/index').default,
    params: [],
  },
  {
    pattern: /^\/settings\/disclaimer$/,
    load: () => require('../../../app/settings/disclaimer').default,
    params: [],
  },
  {
    pattern: /^\/settings\/notices$/,
    load: () => require('../../../app/settings/notices').default,
    params: [],
  },
];
/* eslint-enable @typescript-eslint/no-require-imports */

function resolve(href: string): { Screen: ComponentType; params: Record<string, string> } {
  const [path, query = ''] = href.split('?');
  for (const route of routes) {
    const m = route.pattern.exec(path!);
    if (!m) continue;
    const params: Record<string, string> = {};
    route.params.forEach((name, i) => (params[name] = decodeURIComponent(m[i + 1]!)));
    new URLSearchParams(query).forEach((v, k) => (params[k] = v));
    return { Screen: route.load(), params };
  }
  throw new Error(`No screen for ${href}`);
}

// ── Text dump ────────────────────────────────────────────────────────────────────────────────

interface Node {
  type: string;
  props: Record<string, unknown>;
  children: (Node | string)[] | null;
}

const textOf = (n: Node | string): string =>
  typeof n === 'string' ? n : (n.children ?? []).map(textOf).join('');

function flags(p: Record<string, unknown>): string {
  const s = (p.accessibilityState ?? {}) as Record<string, unknown>;
  const out = Object.entries(s)
    .filter(([, v]) => v === true || v === 'mixed')
    .map(([k]) => k);
  if (p.accessibilityValue && typeof p.accessibilityValue === 'object') {
    const v = p.accessibilityValue as { text?: string; now?: number };
    if (v.text ?? v.now !== undefined) out.push(`value=${v.text ?? v.now}`);
  }
  return out.length ? ` (${out.join(', ')})` : '';
}

function walk(n: Node | string, out: string[], depth: number): void {
  if (typeof n === 'string') return;
  const p = n.props ?? {};
  const pad = '  '.repeat(depth);
  if (n.type === 'Text') {
    const t = textOf(n).replace(/\s+/g, ' ').trim();
    if (t) out.push(`${pad}${t}`);
    return;
  }
  if (n.type === 'TextInput') {
    const label = (p.accessibilityLabel ?? p.placeholder ?? 'input') as string;
    out.push(`${pad}⌨ ${label}: "${(p.value ?? p.defaultValue ?? '') as string}"`);
    return;
  }
  if (n.type === 'Modal' && p.visible === false) return;
  const role = (p.accessibilityRole ?? p.role) as string | undefined;
  const label = p.accessibilityLabel as string | undefined;
  let next = depth;
  if (label && (role || p.accessible)) {
    out.push(`${pad}[${role ?? 'el'}: ${label}${flags(p)}]`);
    next = depth + 1;
  } else if (role === 'button' || role === 'header' || role === 'alert') {
    if (role !== 'button' || p.accessible) out.push(`${pad}<${role}${flags(p)}>`);
  }
  for (const c of n.children ?? []) walk(c, out, next);
}

/** The screen as text: headers, plain text, controls as [role: label (state)]. */
export function dumpScreen(): string {
  const json = screen.toJSON() as Node | Node[] | null;
  const out: string[] = [];
  for (const n of Array.isArray(json) ? json : json ? [json] : []) walk(n, out, 0);
  return out.join('\n');
}

// ── Accessibility audit (§7.17) ──────────────────────────────────────────────────────────────

const TARGET = 48;

/** Controls on screen with no role, no name, or a target under 48 dp high or wide. */
export function auditControls(): string[] {
  const problems: string[] = [];
  const visit = (n: Node | string) => {
    if (typeof n === 'string') return;
    const p = n.props ?? {};
    if (n.type === 'Modal' && p.visible === false) return;
    if (typeof p.onClick === 'function' && p.accessible !== false) {
      const name = ((p.accessibilityLabel as string | undefined) ?? textOf(n)).trim();
      const style = (StyleSheet.flatten(p.style as ViewStyle) ?? {}) as ViewStyle;
      const least = (...sizes: unknown[]) =>
        Math.max(0, ...sizes.filter((v): v is number => typeof v === 'number'));
      const height = least(style.height, style.minHeight);
      const width = least(style.width, style.minWidth);
      if (!p.accessibilityRole && !p.role) problems.push(`no role: "${name}"`);
      if (!/[\p{L}\p{N}]/u.test(name)) problems.push(`no name: "${name}"`);
      if (height < TARGET) problems.push(`${height} dp high: "${name}"`);
      // Without a width a control stretches or wraps its text, so only a set one is checked.
      if (width > 0 && width < TARGET) problems.push(`${width} dp wide: "${name}"`);
    }
    for (const c of n.children ?? []) visit(c);
  };
  const json = screen.toJSON() as Node | Node[] | null;
  for (const n of Array.isArray(json) ? json : json ? [json] : []) visit(n);
  return problems;
}

// ── The device ───────────────────────────────────────────────────────────────────────────────

const settle = async (rounds = 6) => {
  for (let i = 0; i < rounds; i++) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
  }
};

export type Query = string | RegExp;

export class Phone {
  readonly live: LiveDb;
  private stack: string[] = [];
  private unmount: (() => unknown) | null = null;
  private file: string | null;

  private constructor(
    readonly db: Db,
    readonly persona: string,
  ) {
    this.live = liveDb(db);
    const dir = process.env.GYMSIM_OUT;
    this.file = dir ? join(dir, `${persona}.md`) : null;
    if (this.file) {
      mkdirSync(dir!, { recursive: true });
      writeFileSync(this.file, `# ${persona}\n`);
    }
  }

  static async install(persona: string): Promise<Phone> {
    mockNav.pending.length = 0;
    mockNotifications.scheduled.length = 0;
    mockNotifications.granted = true;
    mockFiles.files.clear();
    mockFiles.shared.length = 0;
    mockFiles.picks = null;
    mockFiles.full = false;
    useRestTimerStore.setState({ endsAt: null, notificationId: null, alerts: false });
    return new Phone(await openMigratedTestDb(), persona);
  }

  get repos() {
    return repositories(this.db);
  }

  get route(): string {
    return this.stack.at(-1) ?? '(none)';
  }

  /** Sets the device clock to a local date and time, in the time zone the tests run in. */
  at(date: string, time = '17:00'): this {
    const [y, m, d] = date.split('-').map(Number);
    const [hh, mm] = time.split(':').map(Number);
    mockClock.today = date;
    mockClock.now = new Date(y!, m! - 1, d, hh, mm).toISOString();
    return this;
  }

  /** Moves the clock on by `sec` seconds on the same day, and lets ticking screens catch up. */
  async wait(sec: number): Promise<void> {
    mockClock.now = new Date(Date.parse(mockClock.now) + sec * 1000).toISOString();
    await act(async () => mockTicks.forEach((tick) => tick()));
  }

  note(text: string): void {
    if (this.file) appendFileSync(this.file, `\n> ${text}\n`);
  }

  /** Writes the current screen to the walkthrough, and returns it. */
  look(caption: string): string {
    const text = dumpScreen();
    if (this.file) {
      appendFileSync(
        this.file,
        `\n## ${caption}\n_${mockClock.today} ${new Date(mockClock.now).toTimeString().slice(0, 5)} · ${this.route}_\n\n` +
          '```\n' +
          text +
          '\n```\n',
      );
    }
    return text;
  }

  /**
   * Cold launch, as the root layout does it: reconcile runs (§2.5), then the §7.1 launch rules
   * choose the first screen.
   */
  async launch(): Promise<void> {
    await this.close();
    this.stack = [];
    mockLaunch.reopened = false;
    await reconcileNow(this.db);
    const s = await this.db.getFirstAsync<{ ack: string | null; onboarded: string | null }>(
      'SELECT disclaimer_ack_at AS ack, onboarding_completed_at AS onboarded FROM settings',
    );
    await this.show(!s?.ack ? '/disclaimer' : !s.onboarded ? '/onboarding' : '/');
  }

  /** Opens a screen as a tab tap or a deep link would. */
  async open(href: string): Promise<void> {
    this.stack.push(href);
    await this.render(href);
  }

  private async show(href: string): Promise<void> {
    this.stack.push(href);
    await this.render(href);
  }

  private async render(href: string): Promise<void> {
    await this.close();
    const { Screen, params } = resolve(href);
    mockNav.params = params;
    const wrap = ({ children }: { children: ReactNode }) => (
      <DatabaseProvider value={this.live}>{children}</DatabaseProvider>
    );
    const r = await render(<Screen />, { wrapper: wrap });
    this.unmount = r.unmount;
    await settle();
    await this.follow();
  }

  async close(): Promise<void> {
    const unmount = this.unmount;
    this.unmount = null;
    if (unmount) await act(async () => void (await unmount()));
  }

  /** Follows any router calls the last action made. */
  private async follow(): Promise<void> {
    const moves = mockNav.pending.splice(0);
    if (!moves.length) return;
    for (const m of moves) {
      if (m.kind === 'push') this.stack.push(m.href!);
      else if (m.kind === 'replace') this.stack.splice(-1, 1, m.href!);
      else if (m.kind === 'dismissTo') this.stack.splice(0, this.stack.length, m.href!);
      else this.stack.pop();
    }
    if (!this.stack.length) this.stack.push('/');
    await this.render(this.route);
  }

  find(q: Query, index = 0) {
    const byLabel = screen.queryAllByLabelText(q);
    const byText = screen.queryAllByText(q);
    const all = [...byLabel, ...byText];
    const hit = all.at(index);
    if (!hit) {
      throw new Error(`"${String(q)}" not on ${this.route}. Screen:\n${dumpScreen()}`);
    }
    return hit;
  }

  has(q: Query): boolean {
    return screen.queryAllByLabelText(q).length + screen.queryAllByText(q).length > 0;
  }

  async tap(q: Query, index = 0): Promise<void> {
    const el = this.find(q, index);
    await fireEvent.press(el);
    await settle();
    await this.follow();
  }

  async longPress(q: Query, index = 0): Promise<void> {
    const el = this.find(q, index);
    await fireEvent(el, 'longPress');
    await settle();
  }

  async type(q: Query, text: string, index = 0): Promise<void> {
    const el = this.find(q, index);
    await fireEvent.changeText(el, text);
    await settle();
  }

  async blur(q: Query, index = 0): Promise<void> {
    const el = this.find(q, index);
    await fireEvent(el, 'blur');
    await settle();
  }

  /** Back button or a swipe back. */
  async back(): Promise<void> {
    this.stack.pop();
    if (!this.stack.length) this.stack.push('/');
    await this.render(this.route);
  }

  /** Ticks every set of an exercise still to do, as planned, picking the target RPE if asked. */
  async asPlanned(exercise: string, restSec = 120): Promise<void> {
    const mark = new RegExp(`^Mark ${exercise.toLowerCase()} .*done$`);
    for (;;) {
      const next = screen
        .queryAllByLabelText(mark)
        .find((el) => !(el.props.accessibilityState as { checked?: boolean })?.checked);
      if (!next) return;
      await this.tap(next.props.accessibilityLabel as string);
      if (this.has(/your target/)) await this.tap(/your target/);
      else if (this.has('Skip RPE')) await this.tap('Skip RPE');
      await this.wait(restSec);
    }
  }

  /** Opens a value's sheet, types `digits` over the pre-filled value (D-45) and saves. */
  async enter(label: string, digits: string): Promise<void> {
    await this.tap(label);
    for (const d of digits) await this.tap(d === '.' ? 'Decimal point' : d, 0);
    await this.tap('Save');
  }

  async shutdown(): Promise<void> {
    await this.close();
    await this.db.closeAsync();
  }
}
