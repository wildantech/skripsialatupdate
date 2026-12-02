import {type User} from 'firebase/auth';
import {
  Camera,
  Cloud,
  Image as ImageIcon,
  Loader2,
  Trash2,
  X,
} from 'lucide-react';
import React, {useEffect, useRef, useState} from 'react';
import {
  addParcelPhotoToCloud,
  deleteParcelPhotoFromCloud,
  subscribeToParcelPhotos,
} from '../lib/parcelCloud';
import {
  compressImageToDataUrl,
  type LandParcel,
  loadLocalParcelPhotos,
  type ParcelPhoto,
  saveLocalParcelPhotos,
} from '../lib/parcels';

interface ParcelPhotosPanelProps {
  parcel: LandParcel;
  cloudUser: User | null;
  onSignInRequest: () => void;
  onPhotoCountChanged?: (parcelId: string, count: number) => void;
  compact?: boolean;
}

export const ParcelPhotosPanel: React.FC<ParcelPhotosPanelProps> = ({
  parcel,
  cloudUser,
  onSignInRequest,
  onPhotoCountChanged,
  compact = false,
}) => {
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);

  const [photos, setPhotos] = useState<ParcelPhoto[]>(() =>
    loadLocalParcelPhotos(parcel.id)
  );
  const [captionInput, setCaptionInput] = useState('');
  const [isUploading, setIsUploading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [lightboxPhoto, setLightboxPhoto] = useState<ParcelPhoto | null>(null);

  const isOwnedByUser = !parcel.uid || parcel.uid === cloudUser?.uid;
  const maxPhotosReached = photos.length >= 12;

  useEffect(() => {
    const local = loadLocalParcelPhotos(parcel.id);
    setPhotos(local);

    if (!cloudUser) return;

    const unsub = subscribeToParcelPhotos(
      parcel.id,
      cloudUser.uid,
      isOwnedByUser,
      (cloudPhotos) => {
        setPhotos(cloudPhotos);
        saveLocalParcelPhotos(parcel.id, cloudPhotos);
        onPhotoCountChanged?.(parcel.id, cloudPhotos.length);
      },
      (err) => {
        console.warn('Gagal memuat foto petak dari cloud:', err);
      }
    );

    return () => unsub();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [parcel.id, cloudUser?.uid, isOwnedByUser]);

  const getQuickCoords = (): Promise<{lat?: number; lon?: number}> => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      return Promise.resolve({});
    }
    return new Promise((resolve) => {
      navigator.geolocation.getCurrentPosition(
        (pos) =>
          resolve({
            lat: pos.coords.latitude,
            lon: pos.coords.longitude,
          }),
        () => resolve({}),
        {enableHighAccuracy: true, timeout: 2500, maximumAge: 15000}
      );
    });
  };

  const handleFilePicked = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (photos.length >= 12) {
      setErrorMsg('Maksimal 12 foto per petak lahan.');
      return;
    }

    setErrorMsg(null);
    setIsUploading(true);
    try {
      const [dataUrl, coords] = await Promise.all([
        compressImageToDataUrl(file),
        getQuickCoords(),
      ]);

      const caption =
        captionInput.trim() || `Foto kondisi ${parcel.name}`.slice(0, 200);

      if (cloudUser && isOwnedByUser) {
        const added = await addParcelPhotoToCloud(
          parcel,
          cloudUser.uid,
          {
            caption,
            dataUrl,
            lat: coords.lat,
            lon: coords.lon,
          },
          photos.length
        );
        const merged = [added, ...photos.filter((p) => p.id !== added.id)];
        setPhotos(merged);
        saveLocalParcelPhotos(parcel.id, merged);
        onPhotoCountChanged?.(parcel.id, merged.length);
      } else {
        const localPhoto: ParcelPhoto = {
          id: `photo-${Date.now()}`,
          parcelId: parcel.id,
          caption,
          dataUrl,
          takenAt: new Date().toISOString(),
          lat: coords.lat,
          lon: coords.lon,
          isShared: Boolean(parcel.isShared),
        };
        const next = [localPhoto, ...photos];
        setPhotos(next);
        saveLocalParcelPhotos(parcel.id, next);
        onPhotoCountChanged?.(parcel.id, next.length);
      }

      setCaptionInput('');
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Gagal memproses foto lahan.'
      );
    } finally {
      setIsUploading(false);
    }
  };

  const handleDeletePhoto = async (photo: ParcelPhoto) => {
    if (!isOwnedByUser) return;
    setErrorMsg(null);
    const next = photos.filter((p) => p.id !== photo.id);
    setPhotos(next);
    saveLocalParcelPhotos(parcel.id, next);
    onPhotoCountChanged?.(parcel.id, next.length);
    if (lightboxPhoto?.id === photo.id) {
      setLightboxPhoto(null);
    }

    if (cloudUser) {
      try {
        await deleteParcelPhotoFromCloud(parcel.id, photo.id, next.length);
      } catch (err) {
        setErrorMsg(
          err instanceof Error ? err.message : 'Gagal menghapus foto di cloud.'
        );
      }
    }
  };

  return (
    <div
      className={`${
        compact
          ? 'border-t border-slate-200 pt-2.5'
          : 'rounded-xl border border-slate-200 bg-slate-50/70 p-3.5'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <Camera className="h-3.5 w-3.5 text-emerald-700" />
          <span className="text-xs font-bold text-slate-900">
            Foto Lahan ({photos.length}/12)
          </span>
        </div>

        {isOwnedByUser && (
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={isUploading || maxPhotosReached}
              onClick={() => cameraInputRef.current?.click()}
              className="inline-flex h-7 items-center gap-1 rounded-lg bg-emerald-900 px-2.5 text-[11px] font-semibold text-white hover:bg-emerald-800 disabled:opacity-40 cursor-pointer"
            >
              {isUploading ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : (
                <Camera className="h-3 w-3" />
              )}
              Kamera
            </button>
            <button
              type="button"
              disabled={isUploading || maxPhotosReached}
              onClick={() => galleryInputRef.current?.click()}
              className="inline-flex h-7 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
            >
              <ImageIcon className="h-3 w-3" />
              Galeri
            </button>
          </div>
        )}
      </div>

      {isOwnedByUser && (
        <div className="mt-2">
          <input
            type="text"
            value={captionInput}
            maxLength={120}
            onChange={(e) => setCaptionInput(e.target.value)}
            placeholder="Catatan foto opsional (mis. Kondisi tanah sisi utara)"
            className="h-8 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-[11px] text-slate-800 placeholder:text-slate-400 focus:border-emerald-700 focus:outline-none"
          />
          <input
            ref={cameraInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            onChange={handleFilePicked}
            className="hidden"
          />
          <input
            ref={galleryInputRef}
            type="file"
            accept="image/*"
            onChange={handleFilePicked}
            className="hidden"
          />
        </div>
      )}

      {!cloudUser && (
        <div className="mt-2 flex items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[10px] text-amber-900">
          <span>Foto tersimpan lokal. Masuk Google agar tampil di HP lain.</span>
          <button
            type="button"
            onClick={onSignInRequest}
            className="inline-flex shrink-0 items-center gap-1 rounded bg-amber-900 px-2 py-0.5 font-semibold text-white hover:bg-amber-800 cursor-pointer"
          >
            <Cloud className="h-2.5 w-2.5" />
            Masuk
          </button>
        </div>
      )}

      {errorMsg && (
        <p className="mt-1.5 text-[11px] font-medium text-red-700">
          {errorMsg}
        </p>
      )}

      {photos.length > 0 ? (
        <div className="mt-2.5 grid grid-cols-4 gap-1.5 sm:grid-cols-6">
          {photos.map((photo) => (
            <div
              key={photo.id}
              className="group relative aspect-square overflow-hidden rounded-lg border border-slate-200 bg-slate-100"
            >
              <button
                type="button"
                onClick={() => setLightboxPhoto(photo)}
                className="h-full w-full cursor-pointer"
              >
                <img
                  src={photo.dataUrl}
                  alt={photo.caption}
                  className="h-full w-full object-cover transition-transform group-hover:scale-105"
                />
              </button>
              {isOwnedByUser && (
                <button
                  type="button"
                  onClick={() => void handleDeletePhoto(photo)}
                  aria-label="Hapus foto"
                  className="absolute top-1 right-1 flex h-5 w-5 items-center justify-center rounded-full bg-slate-950/70 text-white opacity-90 hover:bg-red-600 cursor-pointer"
                >
                  <Trash2 className="h-2.5 w-2.5" />
                </button>
              )}
            </div>
          ))}
        </div>
      ) : (
        <p className="mt-2 text-[11px] text-slate-500">
          Belum ada foto dokumentasi pada petak lahan ini.
        </p>
      )}

      {/* Lightbox Preview Modal */}
      {lightboxPhoto && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-xs"
          onClick={() => setLightboxPhoto(null)}
        >
          <div
            className="w-full max-w-lg overflow-hidden rounded-2xl border border-slate-700 bg-slate-900 text-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3">
              <div className="min-w-0 pr-2">
                <p className="truncate text-xs font-bold">
                  {lightboxPhoto.caption}
                </p>
                <p className="text-[10px] text-slate-400">
                  {new Date(lightboxPhoto.takenAt).toLocaleString('id-ID')}
                  {typeof lightboxPhoto.lat === 'number' &&
                  typeof lightboxPhoto.lon === 'number'
                    ? ` · ${lightboxPhoto.lat.toFixed(5)}, ${lightboxPhoto.lon.toFixed(5)}`
                    : ''}
                </p>
              </div>
              <div className="flex items-center gap-1.5">
                {isOwnedByUser && (
                  <button
                    type="button"
                    onClick={() => void handleDeletePhoto(lightboxPhoto)}
                    className="flex h-8 w-8 items-center justify-center rounded-lg bg-red-600/20 text-red-400 hover:bg-red-600 hover:text-white cursor-pointer"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setLightboxPhoto(null)}
                  className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-800 text-slate-300 hover:bg-slate-700 cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
            <div className="flex max-h-[70vh] items-center justify-center bg-black p-2">
              <img
                src={lightboxPhoto.dataUrl}
                alt={lightboxPhoto.caption}
                className="max-h-[65vh] w-auto rounded-lg object-contain"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
