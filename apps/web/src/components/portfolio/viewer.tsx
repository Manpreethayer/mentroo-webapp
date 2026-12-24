'use client';
import '@excalidraw/excalidraw/index.css';
import { Excalidraw, restoreElements } from '@excalidraw/excalidraw';
import type { BinaryFiles, DataURL } from '@excalidraw/excalidraw/types';
import { useEffect, useState } from 'react';
import { Spinner } from '@/components/ui/spinner';
import { api } from '@/lib/api';

async function drawing(handle: string, work: string, board: string, signal: AbortSignal) {
  const scene = await api.pageScene(handle, work, board);
  const files: BinaryFiles = {};
  // Limit concurrent downloads and base64 conversions on memory-constrained phones.
  const remaining = scene.files.values();
  async function loadImages() {
    for (const file of remaining) {
      signal.throwIfAborted();
      const res = await fetch(file.url, { signal });
      if (!res.ok) throw new Error('Image unavailable');
      const blob = await res.blob();
      const dataURL = await new Promise<DataURL>((resolve, reject) => {
        const r = new FileReader();
        r.onload = () => resolve(r.result as DataURL);
        r.onerror = () => reject(r.error);
        r.readAsDataURL(blob);
      });
      files[file.id] = {
        dataURL,
        id: file.id as BinaryFiles[string]['id'],
        mimeType: file.mimeType as BinaryFiles[string]['mimeType'],
        created: Date.now(),
      };
    }
  }
  await Promise.all(Array.from({ length: Math.min(4, scene.files.length) }, loadImages));
  const elements = restoreElements(scene.elements as Parameters<typeof restoreElements>[0], null);
  return { elements, files, scrollToContent: true };
}
export function Viewer({ handle, work, board }: { handle: string; work: string; board: string }) {
  const [initial, setInitial] = useState<Awaited<ReturnType<typeof drawing>>>();
  const [error, setError] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    void drawing(handle, work, board, controller.signal).then(
      (data) => {
        if (!controller.signal.aborted) setInitial(data);
      },
      () => {
        if (!controller.signal.aborted) setError(true);
      },
    );
    return () => controller.abort();
  }, [handle, work, board]);
  if (error)
    return (
      <p className="m-auto" role="alert">
        Couldn’t load this drawing. Try refreshing the page.
      </p>
    );
  if (!initial) return <Spinner className="m-auto" />;
  if (!initial.elements.length) return <p className="m-auto">This board is blank.</p>;
  return (
    <Excalidraw
      viewModeEnabled
      initialData={initial}
      validateEmbeddable={false}
      UIOptions={{ canvasActions: { loadScene: false, saveToActiveFile: false, export: false } }}
    />
  );
}
