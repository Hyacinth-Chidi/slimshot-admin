import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/lib/api/client';
import * as providersApi from '@/lib/api/providers';
import type { ProviderKind, ProviderStatus } from '@/lib/api/providers';
import * as voicesApi from '@/lib/api/voices';
import type { Voice } from '@/lib/api/voices';
import { togglePlayback } from '@/lib/audio/row-player';
import { toast } from '@/lib/use-toast';
import { VoicesPage } from './voices-page';

vi.mock('@/lib/api/providers', async () => {
  const actual = await vi.importActual<typeof import('@/lib/api/providers')>('@/lib/api/providers');
  return { ...actual, fetchProviders: vi.fn() };
});

/** A text-to-speech provider as the server lists it, on or off. */
const voiceProvider = (provider: ProviderKind, active: boolean): ProviderStatus => ({
  provider,
  capability: 'text_to_speech',
  configured: true,
  active,
  updatedAt: null,
});

vi.mock('@/lib/api/voices', async () => {
  const actual = await vi.importActual<typeof import('@/lib/api/voices')>('@/lib/api/voices');
  return {
    ...actual,
    fetchVoices: vi.fn(),
    syncVoices: vi.fn(),
    updateVoice: vi.fn(),
    reorderVoices: vi.fn(),
    makeVoiceSample: vi.fn(),
  };
});
// jsdom has no audio playback; the row player is the seam.
vi.mock('@/lib/audio/row-player', () => ({ togglePlayback: vi.fn(), stopPlayback: vi.fn(), usePlayingId: () => null }));
vi.mock('@/lib/use-toast', () => ({ toast: vi.fn() }));

function voice(overrides: Partial<Voice>): Voice {
  return {
    id: 'v1',
    provider: 'xai',
    providerVoiceId: 'eve',
    label: 'Eve',
    sortOrder: 0,
    enabled: true,
    sampleStorageId: 's1',
    sampleStorageKey: 'slimshot/voices/samples/a.mp3',
    sampleUrl: 'https://cdn.test/a.mp3',
    createdAt: '2026-11-10T09:00:00Z',
    updatedAt: '2026-11-10T09:00:00Z',
    ...overrides,
  };
}

const EVE = voice({});
const REX = voice({
  id: 'v2',
  providerVoiceId: 'rex',
  label: 'Rex',
  sortOrder: 1,
  enabled: false,
  sampleStorageId: null,
  sampleStorageKey: null,
  sampleUrl: null,
});
const RACHEL = voice({ id: 'v3', provider: 'elevenlabs', providerVoiceId: 'a1', label: 'Rachel', sortOrder: 2 });

beforeEach(() => {
  vi.mocked(providersApi.fetchProviders)
    .mockReset()
    .mockResolvedValue([voiceProvider('xai', true), voiceProvider('elevenlabs', true)]);
  vi.mocked(voicesApi.fetchVoices).mockReset().mockResolvedValue([EVE, REX]);
  vi.mocked(voicesApi.syncVoices).mockReset();
  vi.mocked(voicesApi.updateVoice).mockReset();
  vi.mocked(voicesApi.reorderVoices).mockReset();
  vi.mocked(voicesApi.makeVoiceSample).mockReset();
  vi.mocked(togglePlayback).mockReset();
  vi.mocked(toast).mockReset();
});

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <VoicesPage />
    </QueryClientProvider>,
  );
}

const row = (id: string) => screen.getByTestId(`voice-row-${id}`);

/** The names in list order, as their fields hold them. */
async function names() {
  const list = await screen.findByRole('list', { name: 'Voices' });
  return within(list)
    .getAllByRole('listitem')
    .map((li) => (within(li).getByRole('textbox') as HTMLInputElement).value);
}

describe('VoicesPage', () => {
  it('lists voices with label, sample and switch', async () => {
    renderPage();

    expect(await names()).toEqual(['Eve', 'Rex']);
    expect(within(row('v1')).getByText('eve')).toBeInTheDocument();
    expect(within(row('v1')).getByRole('button', { name: 'Play Eve' })).toBeInTheDocument();
    expect(within(row('v1')).getByRole('switch', { name: 'Offer Eve in the app' })).toBeChecked();
    expect(within(row('v2')).getByText('No sample yet')).toBeInTheDocument();
  });

  it('the switch is off and disabled without a sample', async () => {
    renderPage();
    await names();

    const offer = within(row('v2')).getByRole('switch', { name: 'Offer Rex in the app' });
    expect(offer).not.toBeChecked();
    expect(offer).toBeDisabled();
  });

  it('switching a voice off saves it', async () => {
    vi.mocked(voicesApi.updateVoice).mockResolvedValue({ ...EVE, enabled: false });
    renderPage();
    await names();

    await userEvent.click(within(row('v1')).getByRole('switch', { name: 'Offer Eve in the app' }));

    expect(voicesApi.updateVoice).toHaveBeenCalledWith('v1', { enabled: false });
    await waitFor(() =>
      expect(within(row('v1')).getByRole('switch', { name: 'Offer Eve in the app' })).not.toBeChecked(),
    );
  });

  it('Make sample plays the new one', async () => {
    const fresh = 'https://cdn.test/rex-new.mp3';
    vi.mocked(voicesApi.makeVoiceSample).mockResolvedValue({
      ...REX,
      sampleUrl: fresh,
      sampleStorageId: 's1',
      sampleStorageKey: 'slimshot/voices/samples/new.mp3',
    });
    renderPage();
    await names();

    await userEvent.click(within(row('v2')).getByRole('button', { name: 'Make sample for Rex' }));

    expect(voicesApi.makeVoiceSample).toHaveBeenCalledWith('v2');
    await waitFor(() => expect(togglePlayback).toHaveBeenCalledWith('voice:v2', fresh));
    expect(within(row('v2')).getByRole('button', { name: 'Play Rex' })).toBeInTheDocument();
    expect(within(row('v2')).getByRole('switch', { name: 'Offer Rex in the app' })).toBeEnabled();
  });

  it('renaming saves on blur', async () => {
    vi.mocked(voicesApi.updateVoice).mockResolvedValue({ ...REX, label: 'Rex Deep' });
    renderPage();
    await names();
    const field = within(row('v2')).getByRole('textbox', { name: 'Name of rex' });

    await userEvent.clear(field);
    await userEvent.type(field, '  Rex Deep ');
    expect(voicesApi.updateVoice).not.toHaveBeenCalled();
    await userEvent.tab();

    expect(voicesApi.updateVoice).toHaveBeenCalledWith('v2', { label: 'Rex Deep' });
  });

  it('a name left unchanged or empty saves nothing, and an empty one goes back', async () => {
    renderPage();
    await names();
    const field = within(row('v2')).getByRole('textbox', { name: 'Name of rex' });

    await userEvent.click(field);
    await userEvent.tab();
    await userEvent.clear(field);
    await userEvent.tab();

    expect(voicesApi.updateVoice).not.toHaveBeenCalled();
    expect(field).toHaveValue('Rex');
  });

  it('dragging reorders and saves the full order', async () => {
    vi.mocked(voicesApi.reorderVoices).mockResolvedValue([REX, EVE]);
    renderPage();
    await names();

    fireEvent.dragStart(row('v2'));
    fireEvent.dragOver(row('v1'));
    fireEvent.drop(row('v1'));

    await waitFor(() => expect(voicesApi.reorderVoices).toHaveBeenCalledWith(['v2', 'v1']));
    expect(await names()).toEqual(['Rex', 'Eve']);
  });

  it('moves a voice with its arrows too', async () => {
    vi.mocked(voicesApi.reorderVoices).mockResolvedValue([REX, EVE]);
    renderPage();
    await names();

    expect(within(row('v1')).getByRole('button', { name: 'Move Eve up' })).toBeDisabled();
    await userEvent.click(within(row('v1')).getByRole('button', { name: 'Move Eve down' }));

    expect(voicesApi.reorderVoices).toHaveBeenCalledWith(['v2', 'v1']);
  });

  it('Sync from xAI adds the new voices', async () => {
    const ara = voice({
      id: 'v3',
      providerVoiceId: 'ara',
      label: 'Ara',
      sortOrder: 2,
      enabled: false,
      sampleStorageId: null,
      sampleStorageKey: null,
      sampleUrl: null,
    });
    vi.mocked(voicesApi.syncVoices).mockResolvedValue([EVE, REX, ara]);
    renderPage();
    await names();

    await userEvent.click(screen.getByRole('button', { name: 'Sync from xAI' }));

    expect(voicesApi.syncVoices).toHaveBeenCalledWith('xai');
    expect(await names()).toEqual(['Eve', 'Rex', 'Ara']);
    expect(toast).toHaveBeenCalledWith('1 new voice, switched off');
  });

  it('Sync from ElevenLabs sends its provider', async () => {
    vi.mocked(voicesApi.syncVoices).mockResolvedValue([EVE, REX, RACHEL]);
    renderPage();
    await names();

    await userEvent.click(screen.getByRole('button', { name: 'Sync from ElevenLabs' }));

    expect(voicesApi.syncVoices).toHaveBeenCalledWith('elevenlabs');
    expect(await names()).toEqual(['Eve', 'Rex', 'Rachel']);
  });

  it('without a text-to-speech key, Sync says to add one on Providers', async () => {
    const message = 'Add an ElevenLabs key under Text to speech on the AI providers page.';
    vi.mocked(voicesApi.syncVoices).mockRejectedValue(
      new ApiError({ code: 'TTS_UNAVAILABLE', message, traceId: 't' }, 503),
    );
    renderPage();
    await names();

    await userEvent.click(screen.getByRole('button', { name: 'Sync from ElevenLabs' }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(message);
    expect(within(alert).getByRole('link', { name: 'Open AI providers' })).toHaveAttribute('href', '/system/providers');
  });

  it('says how to start when there are no voices', async () => {
    vi.mocked(voicesApi.fetchVoices).mockResolvedValue([]);
    renderPage();
    expect(
      await screen.findByText('No voices yet. Sync from a provider to add its voices, switched off.'),
    ).toBeInTheDocument();
  });

  it('each voice names its provider', async () => {
    vi.mocked(voicesApi.fetchVoices).mockResolvedValue([EVE, RACHEL]);
    renderPage();
    await names();

    expect(within(row('v1')).getByText('xAI')).toBeInTheDocument();
    expect(within(row('v3')).getByText('ElevenLabs')).toBeInTheDocument();
    expect(
      screen.getByText(
        "The app lists the voices switched on, in this order, from every provider that's on. A voice needs a sample before it goes on.",
      ),
    ).toBeInTheDocument();
  });

  it('a voice whose provider is off says so', async () => {
    vi.mocked(voicesApi.fetchVoices).mockResolvedValue([EVE, RACHEL]);
    vi.mocked(providersApi.fetchProviders).mockResolvedValue([
      voiceProvider('xai', true),
      voiceProvider('elevenlabs', false),
    ]);
    renderPage();
    await names();

    expect(await within(row('v3')).findByText('ElevenLabs is off')).toBeInTheDocument();
    expect(within(row('v1')).queryByText(/is off/)).toBeNull();
  });

  it('Shuffle asks first, then saves every voice in a new order', async () => {
    vi.mocked(voicesApi.fetchVoices).mockResolvedValue([EVE, REX, RACHEL]);
    const byId: Record<string, Voice> = { v1: EVE, v2: REX, v3: RACHEL };
    vi.mocked(voicesApi.reorderVoices).mockImplementation(async (ids) => ids.map((id) => byId[id]));
    const random = vi.spyOn(Math, 'random').mockReturnValue(0);
    try {
      renderPage();
      await names();

      await userEvent.click(screen.getByRole('button', { name: 'Shuffle' }));
      const dialog = await screen.findByRole('dialog');
      expect(dialog).toHaveTextContent('Shuffle the voices?');
      expect(dialog).toHaveTextContent('The app will show the new order.');
      expect(voicesApi.reorderVoices).not.toHaveBeenCalled();

      await userEvent.click(within(dialog).getByRole('button', { name: 'Shuffle' }));

      await waitFor(() => expect(voicesApi.reorderVoices).toHaveBeenCalledTimes(1));
      const sent = vi.mocked(voicesApi.reorderVoices).mock.calls[0][0];
      expect([...sent].sort()).toEqual(['v1', 'v2', 'v3']);
      expect(sent).not.toEqual(['v1', 'v2', 'v3']);
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    } finally {
      random.mockRestore();
    }
  });

  it('Cancel shuffles nothing', async () => {
    renderPage();
    await names();

    await userEvent.click(screen.getByRole('button', { name: 'Shuffle' }));
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Cancel' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(voicesApi.reorderVoices).not.toHaveBeenCalled();
  });

  it('Shuffle needs two voices', async () => {
    vi.mocked(voicesApi.fetchVoices).mockResolvedValue([EVE]);
    renderPage();
    await names();
    expect(screen.getByRole('button', { name: 'Shuffle' })).toBeDisabled();
  });

  it('a failed shuffle puts the order back', async () => {
    vi.mocked(voicesApi.fetchVoices).mockResolvedValue([EVE, REX, RACHEL]);
    vi.mocked(voicesApi.reorderVoices).mockRejectedValue(new Error('Server down'));
    renderPage();
    await names();

    await userEvent.click(screen.getByRole('button', { name: 'Shuffle' }));
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Shuffle' }));

    await waitFor(() => expect(toast).toHaveBeenCalledWith('Server down', 'error'));
    expect(await names()).toEqual(['Eve', 'Rex', 'Rachel']);
  });
});
