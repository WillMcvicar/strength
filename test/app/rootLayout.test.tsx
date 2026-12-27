// Screen tests live here, not in app/, because Expo Router would route any file under app/.
// The launch gate (DESIGN §4.6, §6.3, §7.1): the database opens and the fonts load before any
// screen renders, a failed migration blocks the app with a plain-words message, and the
// disclaimer comes before everything else until it is acknowledged (FR-5).
import { fireEvent, render, screen } from '@testing-library/react-native';
import { useFonts } from 'expo-font';

import RootLayout from '../../app/_layout';
import { exportRawDatabase } from '@/features/backup';
import { useOpenDatabase } from '@/features/database';
import { useDisclaimer } from '@/features/disclaimer';
import { openAfterOnboarding } from '@/features/launch';
import { useOnboarding } from '@/features/onboarding';
import { useReconcile } from '@/features/reconcile';
import { useStoredTheme } from '@/features/theme';

const mockNavigate = jest.fn();
let mockSegments = ['(tabs)'];
jest.mock('expo-font', () => ({ useFonts: jest.fn() }));
jest.mock('expo-router', () => {
  const { Text } = jest.requireActual('react-native');
  // Renders the names of the screens the stack would allow.
  function Stack({ children }: { children: unknown }) {
    return children;
  }
  Stack.Screen = function Screen({ name }: { name: string }) {
    return <Text>{`screen:${name}`}</Text>;
  };
  Stack.Protected = function Protected({ guard, children }: { guard: boolean; children: unknown }) {
    return guard ? children : null;
  };
  return {
    Stack,
    router: { navigate: (href: string) => mockNavigate(href) },
    useSegments: () => mockSegments,
  };
});
jest.mock('@/features/disclaimer', () => ({ useDisclaimer: jest.fn() }));
jest.mock('@/features/onboarding', () => ({ useOnboarding: jest.fn() }));
jest.mock('@/features/theme', () => ({ useStoredTheme: jest.fn(() => true) }));
jest.mock('@/features/backup', () => ({ exportRawDatabase: jest.fn() }));
jest.mock('@/features/reconcile', () => ({ useReconcile: jest.fn() }));
jest.mock('@/features/database', () => ({
  DatabaseProvider: ({ children }: { children: unknown }) => children,
  useOpenDatabase: jest.fn(),
}));

const fonts = jest.mocked(useFonts);
const database = jest.mocked(useOpenDatabase);
const ready = { status: 'ready', db: {} } as ReturnType<typeof useOpenDatabase>;
const disclaimer = jest.mocked(useDisclaimer);
const gate = (
  status: ReturnType<typeof useDisclaimer>['status'],
  error: Error | null = null,
): ReturnType<typeof useDisclaimer> => ({
  status,
  error,
  acknowledge: jest.fn(),
  saving: false,
  saveFailed: false,
});

const onboarding = jest.mocked(useOnboarding);
const onboardingGate = (
  status: ReturnType<typeof useOnboarding>['status'],
  error: Error | null = null,
): ReturnType<typeof useOnboarding> => ({
  status,
  error,
  complete: jest.fn(),
  saving: false,
});

beforeEach(() => {
  disclaimer.mockReturnValue(gate('acknowledged'));
  onboarding.mockReturnValue(onboardingGate('done'));
});

describe('RootLayout', () => {
  it('shows a blocking, accessible error when the database cannot be opened', async () => {
    fonts.mockReturnValue([true, null]);
    database.mockReturnValue({ status: 'failed', error: new Error('Missing migration: 0001_x') });
    await render(<RootLayout />);

    expect(screen.getByRole('header', { name: 'Your data couldn’t be opened' })).toBeTruthy();
    expect(screen.getByRole('alert')).toHaveTextContent(/Nothing has been deleted/);
    expect(screen.getByText('Missing migration: 0001_x')).toBeTruthy();
  });

  it('offers the raw database when it can’t be opened (§4.6)', async () => {
    fonts.mockReturnValue([true, null]);
    database.mockReturnValue({ status: 'failed', error: new Error('disk image is malformed') });
    jest.mocked(exportRawDatabase).mockResolvedValue({ ok: false, message: 'Couldn’t export.' });
    await render(<RootLayout />);
    await fireEvent.press(screen.getByRole('button', { name: 'Export raw database' }));
    expect(await screen.findByText('Couldn’t export.')).toBeOnTheScreen();
  });

  it('renders nothing until the stored theme is applied (FR-12.6)', async () => {
    fonts.mockReturnValue([true, null]);
    database.mockReturnValue(ready);
    jest.mocked(useStoredTheme).mockReturnValueOnce(false);
    await render(<RootLayout />);
    expect(screen.queryByText(/^screen:/)).toBeNull();
  });

  it('renders nothing until the fonts have loaded', async () => {
    fonts.mockReturnValue([false, null]);
    database.mockReturnValue(ready);
    await render(<RootLayout />);

    expect(screen.queryByText(/^screen:/)).toBeNull();
  });

  it('renders the app once the database is open and the fonts have loaded', async () => {
    fonts.mockReturnValue([true, null]);
    database.mockReturnValue(ready);
    await render(<RootLayout />);
    // DESIGN §2.5: reconcile runs from inside the database provider.
    expect(useReconcile).toHaveBeenCalled();

    expect(screen.getByText('screen:(tabs)')).toBeTruthy();
  });

  it('falls back to system fonts rather than blocking the app if they fail to load', async () => {
    fonts.mockReturnValue([false, new Error('font missing')]);
    database.mockReturnValue(ready);
    await render(<RootLayout />);

    expect(screen.getByText('screen:(tabs)')).toBeTruthy();
  });

  it('shows only the disclaimer until it is acknowledged (FR-5.1, §7.1 rule 2)', async () => {
    fonts.mockReturnValue([true, null]);
    database.mockReturnValue(ready);
    disclaimer.mockReturnValue(gate('needed'));
    await render(<RootLayout />);

    expect(screen.getByText('screen:disclaimer')).toBeTruthy();
    expect(screen.queryByText('screen:(tabs)')).toBeNull();
  });

  it('never shows the disclaimer again once acknowledged (FR-5.3)', async () => {
    fonts.mockReturnValue([true, null]);
    database.mockReturnValue(ready);
    await render(<RootLayout />);

    expect(screen.getByText('screen:(tabs)')).toBeTruthy();
    expect(screen.queryByText('screen:disclaimer')).toBeNull();
  });

  it('renders nothing while it reads whether the disclaimer was acknowledged', async () => {
    fonts.mockReturnValue([true, null]);
    database.mockReturnValue(ready);
    disclaimer.mockReturnValue(gate('loading'));
    await render(<RootLayout />);

    expect(screen.queryByText(/^screen:/)).toBeNull();
  });

  it('§7.1 rule 3: onboarding follows the disclaimer and precedes the tabs', async () => {
    fonts.mockReturnValue([true, null]);
    database.mockReturnValue(ready);
    onboarding.mockReturnValue(onboardingGate('needed'));
    await render(<RootLayout />);

    expect(screen.getByText('screen:onboarding')).toBeTruthy();
    expect(screen.queryByText('screen:(tabs)')).toBeNull();
    expect(screen.queryByText('screen:disclaimer')).toBeNull();
  });

  it('§7.15 step 5: opens what onboarding ended on, once, when the tabs are showing', async () => {
    fonts.mockReturnValue([true, null]);
    database.mockReturnValue(ready);
    onboarding.mockReturnValue(onboardingGate('needed'));
    mockSegments = ['onboarding'];
    const view = await render(<RootLayout />);
    openAfterOnboarding('/plans');
    await view.rerender(<RootLayout />);
    expect(mockNavigate).not.toHaveBeenCalled();

    // The guard has flipped, but the router hasn't moved to the tabs yet.
    onboarding.mockReturnValue(onboardingGate('done'));
    await view.rerender(<RootLayout />);
    expect(mockNavigate).not.toHaveBeenCalled();

    mockSegments = ['(tabs)'];
    await view.rerender(<RootLayout />);
    await view.rerender(<RootLayout />);
    expect(mockNavigate.mock.calls).toEqual([['/plans']]);
  });

  it('never shows onboarding again once it is done', async () => {
    fonts.mockReturnValue([true, null]);
    database.mockReturnValue(ready);
    await render(<RootLayout />);

    expect(screen.getByText('screen:(tabs)')).toBeTruthy();
    expect(screen.queryByText('screen:onboarding')).toBeNull();
  });

  it('shows the disclaimer first, even when onboarding is also outstanding', async () => {
    fonts.mockReturnValue([true, null]);
    database.mockReturnValue(ready);
    disclaimer.mockReturnValue(gate('needed'));
    onboarding.mockReturnValue(onboardingGate('needed'));
    await render(<RootLayout />);

    expect(screen.getByText('screen:disclaimer')).toBeTruthy();
    expect(screen.queryByText('screen:onboarding')).toBeNull();
  });

  it('renders nothing while it reads whether onboarding is done', async () => {
    fonts.mockReturnValue([true, null]);
    database.mockReturnValue(ready);
    onboarding.mockReturnValue(onboardingGate('loading'));
    await render(<RootLayout />);

    expect(screen.queryByText('screen:(tabs)')).toBeNull();
    expect(screen.queryByText('screen:onboarding')).toBeNull();
  });

  it('explains a failed onboarding read with the blocking error (§4.6)', async () => {
    fonts.mockReturnValue([true, null]);
    database.mockReturnValue(ready);
    onboarding.mockReturnValue(onboardingGate('failed', new Error('settings row missing')));
    await render(<RootLayout />);

    expect(screen.getByRole('alert')).toBeTruthy();
    expect(screen.getByText('settings row missing')).toBeTruthy();
  });

  it('explains a failed settings read with the blocking error, not a crash (§4.6)', async () => {
    fonts.mockReturnValue([true, null]);
    database.mockReturnValue(ready);
    disclaimer.mockReturnValue(gate('failed', new Error('disk I/O error')));
    await render(<RootLayout />);

    expect(screen.getByRole('header', { name: 'Your data couldn’t be opened' })).toBeTruthy();
    expect(screen.getByText('disk I/O error')).toBeTruthy();
    expect(screen.queryByText(/^screen:/)).toBeNull();
  });
});

describe('AC-36 Disclaimer', () => {
  beforeEach(() => {
    fonts.mockReturnValue([true, null]);
    database.mockReturnValue(ready);
  });

  it('shows on a fresh install before onboarding (the screen needs "I understand")', async () => {
    disclaimer.mockReturnValue(gate('needed'));
    onboarding.mockReturnValue(onboardingGate('needed'));
    await render(<RootLayout />);

    expect(screen.getByText('screen:disclaimer')).toBeTruthy();
    expect(screen.queryByText('screen:onboarding')).toBeNull();
  });

  it('does not appear on relaunch, including after an update, once acknowledged', async () => {
    // The acknowledgement lives in the database, which an app update keeps (FR-5.3).
    await render(<RootLayout />);
    expect(screen.queryByText('screen:disclaimer')).toBeNull();
  });

  // It stays readable in Settings → About: test/app/settings.test.tsx.
});
