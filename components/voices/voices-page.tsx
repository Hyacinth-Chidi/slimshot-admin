'use client';

import Link from 'next/link';
import { useState, type DragEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { RefreshCw, Shuffle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { LoadingRegion, Skeleton } from '@/components/ui/skeleton';
import { ApiError } from '@/lib/api/client';
import { fetchProviders, PROVIDER_LABELS, providersQueryKey, type ProviderKind } from '@/lib/api/providers';
import { fetchVoices, reorderVoices, syncVoices, voicesQueryKey, type Voice } from '@/lib/api/voices';
import { cn } from '@/lib/cn';
import { toast } from '@/lib/use-toast';
import { voiceError, VoiceRow } from './voice-row';

/** The providers voices come from: the server's text-to-speech providers (CAPABLE_PROVIDERS). */
const VOICE_PROVIDERS: ProviderKind[] = ['xai', 'elevenlabs'];

/** `ids` with `id` moved to where `targetId` was. */
function moved(ids: string[], id: string, targetId: string): string[] {
  const next = ids.filter((x) => x !== id);
  next.splice(ids.indexOf(targetId), 0, id);
  return next;
}

/**
 * `ids` in a random order (Fisher–Yates), never the order they came in: a
 * Shuffle that changed nothing would read as broken. Where the draw lands on
 * the same order, the first voice goes to the end instead.
 */
export function shuffled(ids: string[]): string[] {
  const next = [...ids];
  for (let i = next.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [next[i], next[j]] = [next[j], next[i]];
  }
  if (next.length > 1 && next.every((id, i) => id === ids[i])) next.push(next.shift()!);
  return next;
}

function VoicesSkeleton() {
  return (
    <LoadingRegion label="Loading voices" className="flex flex-col gap-2">
      {Array.from({ length: 4 }, (_, i) => (
        <div key={i} className="flex items-center gap-3 rounded-lg border border-border bg-surface p-3">
          <Skeleton className="h-4 w-4" />
          <Skeleton className={i % 2 ? 'h-9 w-40' : 'h-9 w-52'} />
          <Skeleton className="ml-auto h-8 w-28" />
        </div>
      ))}
    </LoadingRegion>
  );
}

/**
 * The voices the app's Text to speech offers, from every provider: synced
 * from a provider switched off, named, given a sample, switched on, and put
 * in order — by hand, or mixed with Shuffle. The order is saved whole, shown
 * at once and put back if the server refuses it; moves wait for the previous
 * save, so two saves never race.
 */
export function VoicesPage() {
  const queryClient = useQueryClient();
  const [dragId, setDragId] = useState<string | null>(null);
  const [shuffleOpen, setShuffleOpen] = useState(false);
  // The server's own sentence when syncing cannot run (no key): a setup step, kept on screen.
  const [syncBlocked, setSyncBlocked] = useState<string | null>(null);

  const voicesQuery = useQuery({ queryKey: voicesQueryKey, queryFn: fetchVoices });
  // Which providers are on, so a voice of one that is off can say why the app does not list it.
  const providersQuery = useQuery({
    queryKey: providersQueryKey('text_to_speech'),
    queryFn: () => fetchProviders('text_to_speech'),
  });
  // While unknown (loading, or the list failed), nothing is said to be off.
  const providerOn = (provider: ProviderKind) =>
    providersQuery.data?.some((p) => p.provider === provider && p.active) ?? true;

  const sync = useMutation({
    mutationFn: (provider: ProviderKind) => syncVoices(provider),
    onMutate: () => setSyncBlocked(null),
    onSuccess: (list) => {
      const known = new Set((queryClient.getQueryData<Voice[]>(voicesQueryKey) ?? []).map((v) => v.id));
      const added = list.filter((v) => !known.has(v.id)).length;
      queryClient.setQueryData(voicesQueryKey, list);
      toast(added === 0 ? 'No new voices' : `${added} new ${added === 1 ? 'voice' : 'voices'}, switched off`);
    },
    onError: (error) => {
      if (error instanceof ApiError && error.code === 'TTS_UNAVAILABLE') setSyncBlocked(error.message);
      else toast(voiceError(error, 'Couldn’t sync the voices.'), 'error');
    },
  });

  const reorder = useMutation({
    mutationFn: (ids: string[]) => reorderVoices(ids),
    onMutate: async (ids) => {
      await queryClient.cancelQueries({ queryKey: voicesQueryKey });
      const previous = queryClient.getQueryData<Voice[]>(voicesQueryKey);
      if (previous) {
        const byId = new Map(previous.map((v) => [v.id, v]));
        queryClient.setQueryData(voicesQueryKey, ids.map((id) => byId.get(id)!));
      }
      return { previous };
    },
    onSuccess: (list) => queryClient.setQueryData(voicesQueryKey, list),
    onError: (error, _ids, context) => {
      if (context?.previous) queryClient.setQueryData(voicesQueryKey, context.previous);
      toast(voiceError(error, 'Couldn’t save the order.'), 'error');
      queryClient.invalidateQueries({ queryKey: voicesQueryKey });
    },
  });

  const voices = voicesQuery.data ?? [];
  const ids = voices.map((v) => v.id);

  function move(id: string, by: -1 | 1) {
    const target = ids[ids.indexOf(id) + by];
    if (target !== undefined) reorder.mutate(moved(ids, id, target));
  }

  function drop(targetId: string) {
    if (dragId && dragId !== targetId && !reorder.isPending) reorder.mutate(moved(ids, dragId, targetId));
    setDragId(null);
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-subtle">
          The app lists the voices switched on, in this order, from every provider that&apos;s on. A voice needs a
          sample before it goes on.
        </p>
        <div className="flex flex-wrap gap-2">
          {VOICE_PROVIDERS.map((provider) => (
            <Button
              key={provider}
              variant="secondary"
              disabled={sync.isPending}
              onClick={() => sync.mutate(provider)}
            >
              <RefreshCw
                className={cn('size-4', sync.isPending && sync.variables === provider && 'animate-spin')}
                aria-hidden="true"
              />
              {`Sync from ${PROVIDER_LABELS[provider]}`}
            </Button>
          ))}
          <Button
            variant="secondary"
            disabled={voices.length < 2 || reorder.isPending}
            onClick={() => setShuffleOpen(true)}
          >
            <Shuffle className="size-4" aria-hidden="true" />
            Shuffle
          </Button>
        </div>
      </div>

      {syncBlocked && (
        <div
          role="alert"
          className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-xl border border-warning/30 bg-warning/10 px-3.5 py-3 text-sm text-[#FDE68A]"
        >
          <p>{syncBlocked}</p>
          <Link href="/system/providers" className="font-medium underline-offset-2 hover:underline">
            Open AI providers
          </Link>
        </div>
      )}

      {voicesQuery.isLoading ? (
        <VoicesSkeleton />
      ) : voicesQuery.isError ? (
        <div role="alert" className="flex flex-col items-center gap-3 py-12 text-center">
          <p className="text-sm text-muted">Couldn’t load the voices.</p>
          <Button variant="secondary" onClick={() => voicesQuery.refetch()}>
            Retry
          </Button>
        </div>
      ) : voices.length === 0 ? (
        <p className="py-12 text-center text-sm text-subtle">
          No voices yet. Sync from a provider to add its voices, switched off.
        </p>
      ) : (
        <ol aria-label="Voices" className="flex flex-col gap-2">
          {voices.map((voice, i) => (
            <VoiceRow
              key={voice.id}
              voice={voice}
              index={i}
              count={voices.length}
              providerOn={providerOn(voice.provider)}
              reordering={reorder.isPending}
              onMove={(by) => move(voice.id, by)}
              drag={{
                draggable: !reorder.isPending,
                onDragStart: () => setDragId(voice.id),
                onDragOver: (e: DragEvent) => e.preventDefault(),
                onDrop: (e: DragEvent) => {
                  e.preventDefault();
                  drop(voice.id);
                },
                onDragEnd: () => setDragId(null),
              }}
            />
          ))}
        </ol>
      )}

      {/* Asked first: a shuffle replaces an order that may have been arranged by hand. */}
      <Dialog open={shuffleOpen} onOpenChange={setShuffleOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Shuffle the voices?</DialogTitle>
            <DialogDescription>The app will show the new order.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setShuffleOpen(false)}>
              Cancel
            </Button>
            <Button
              onClick={() => {
                setShuffleOpen(false);
                reorder.mutate(shuffled(ids));
              }}
            >
              Shuffle
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
