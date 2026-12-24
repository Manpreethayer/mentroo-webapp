'use client';

import { Camera, UserRound } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
} from '@/components/ui/dialog';
import { Slider } from '@/components/ui/slider';

export function Photo({
  photo,
  change,
}: {
  photo: string | null;
  change: (v: string | null) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [image, setImage] = useState<ImageBitmap>();
  useEffect(() => () => image?.close(), [image]);
  async function load(file: File) {
    try {
      if (
        !['image/png', 'image/jpeg', 'image/webp'].includes(file.type) ||
        file.size > 12 * 1024 * 1024
      )
        throw new Error();
      const bitmap = await createImageBitmap(file);
      setImage(bitmap);
    } catch {
      toast.error('Choose a JPG, PNG or WebP photo under 12 MB.');
    }
  }
  return (
    <div className="flex flex-wrap items-center gap-3">
      <div className="grid size-16 shrink-0 place-items-center overflow-hidden rounded-full border bg-secondary text-brand">
        {photo ? (
          // biome-ignore lint/performance/noImgElement: local JPEG crop
          <img src={photo} alt="Your profile" width={64} height={64} />
        ) : (
          <UserRound />
        )}
      </div>
      <input
        aria-label="Profile image"
        type="file"
        hidden
        accept="image/png,image/jpeg,image/webp"
        ref={input}
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void load(file);
          e.target.value = '';
        }}
      />
      <Button variant="outline" className="h-11" onClick={() => input.current?.click()}>
        <Camera data-icon="inline-start" />
        {photo ? 'Change photo' : 'Add photo'}
      </Button>
      {photo && (
        <Button variant="ghost" className="h-11" onClick={() => change(null)}>
          Remove
        </Button>
      )}
      {image && <Crop image={image} close={() => setImage(undefined)} save={change} />}
    </div>
  );
}

function Crop({
  image,
  close,
  save,
}: {
  image: ImageBitmap;
  close: () => void;
  save: (v: string) => void;
}) {
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const canvas = useRef<HTMLCanvasElement>(null);
  const start = useRef<{ x: number; y: number } | null>(null);
  const scale = (384 / Math.min(image.width, image.height)) * zoom;
  const clamp = (value: number, size: number) =>
    Math.sign(value) * Math.min(Math.abs(value), (size * scale - 384) / 2);
  const x = clamp(offset.x, image.width),
    y = clamp(offset.y, image.height);
  useEffect(() => {
    const ctx = canvas.current?.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = 'white';
    ctx.fillRect(0, 0, 384, 384);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(
      image,
      192 - (image.width * scale) / 2 + x,
      192 - (image.height * scale) / 2 + y,
      image.width * scale,
      image.height * scale,
    );
  }, [image, scale, x, y]);
  return (
    <Dialog open onOpenChange={close}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto">
        <DialogTitle>Adjust photo</DialogTitle>
        <DialogDescription>Drag to position, then adjust the zoom.</DialogDescription>
        <canvas
          ref={canvas}
          width={384}
          height={384}
          className="mx-auto aspect-square w-full max-w-64 cursor-grab touch-none rounded-full active:cursor-grabbing"
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            const k = 384 / e.currentTarget.clientWidth;
            start.current = { x: e.clientX * k - x, y: e.clientY * k - y };
          }}
          onPointerMove={(e) => {
            if (!start.current) return;
            const k = 384 / e.currentTarget.clientWidth;
            setOffset({
              x: clamp(e.clientX * k - start.current.x, image.width),
              y: clamp(e.clientY * k - start.current.y, image.height),
            });
          }}
          onLostPointerCapture={() => {
            start.current = null;
          }}
        />
        <Slider
          aria-label="Photo zoom"
          min={1}
          max={4}
          step={0.01}
          value={[zoom]}
          onValueChange={(v) => setZoom(v[0] ?? 1)}
          className="h-10"
        />
        <DialogFooter>
          <Button variant="ghost" className="h-11" onClick={close}>
            Cancel
          </Button>
          <Button
            className="h-11"
            onClick={() => {
              if (!canvas.current) return;
              for (const quality of [0.87, 0.75, 0.55, 0.35]) {
                const jpeg = canvas.current.toDataURL('image/jpeg', quality);
                if (jpeg.length <= 90000) {
                  save(jpeg);
                  close();
                  return;
                }
              }
              toast.error('Try a smaller photo.');
            }}
          >
            Use photo
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
