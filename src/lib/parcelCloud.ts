import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  type Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {db, handleFirestoreError, OperationType} from './firebase';
import {type LandParcel, type ParcelPhoto, type ParcelSamplePoint} from './parcels';

interface FirestoreCoord {
  lat: number;
  lon: number;
}

interface FirestoreParcelDoc {
  id: string;
  uid: string;
  name: string;
  owner?: string;
  targetCrop: string;
  coordinates: FirestoreCoord[];
  samples: ParcelSamplePoint[];
  elevationMdpl?: number | null;
  source: 'drawn' | 'auto_points' | 'imported' | 'gps_walk';
  syncedToSheet: boolean;
  isShared: boolean;
  photoCount: number;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

interface FirestorePhotoDoc {
  id: string;
  parcelId: string;
  uid: string;
  caption: string;
  dataUrl: string;
  takenAt: string;
  lat?: number;
  lon?: number;
  isShared: boolean;
  createdAt?: Timestamp;
}

export function sanitizeFirestoreId(rawId: string): string {
  const cleaned = rawId.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 128);
  if (cleaned.length >= 3) return cleaned;
  return `parcel-${Date.now()}`;
}

function toFirestoreCoordinates(coords: [number, number][]): FirestoreCoord[] {
  return coords
    .slice(0, 500)
    .filter(([lat, lon]) => Number.isFinite(lat) && Number.isFinite(lon))
    .map(([lat, lon]) => ({
      lat: Number(lat.toFixed(7)),
      lon: Number(lon.toFixed(7)),
    }));
}

function toFirestoreSamples(samples: ParcelSamplePoint[]): ParcelSamplePoint[] {
  return samples.slice(0, 200).map((s) => ({
    id: sanitizeFirestoreId(s.id || `pt-${Date.now()}`),
    lat: Number(s.lat) || 0,
    lon: Number(s.lon) || 0,
    n: Number(s.n) || 0,
    p: Number(s.p) || 0,
    k: Number(s.k) || 0,
    ph: Number(s.ph) || 0,
    ec: Number(s.ec) || 0,
    temp: Number(s.temp) || 0,
    moist: Number(s.moist) || 0,
    recordedAt: String(s.recordedAt || new Date().toISOString()).slice(0, 40),
    source:
      s.source === 'ble' || s.source === 'manual' || s.source === 'sheet'
        ? s.source
        : 'manual',
  }));
}

function fromFirestoreParcel(data: FirestoreParcelDoc): LandParcel {
  return {
    id: data.id,
    uid: data.uid,
    name: data.name,
    owner: data.owner,
    targetCrop: data.targetCrop || 'Singkong',
    coordinates: Array.isArray(data.coordinates)
      ? data.coordinates.map((c) => [c.lat, c.lon] as [number, number])
      : [],
    samples: Array.isArray(data.samples) ? data.samples : [],
    elevationMdpl: data.elevationMdpl ?? null,
    createdAt: data.createdAt?.toDate
      ? data.createdAt.toDate().toISOString()
      : new Date().toISOString(),
    source: data.source || 'drawn',
    syncedToSheet: Boolean(data.syncedToSheet),
    isShared: Boolean(data.isShared),
    photoCount: typeof data.photoCount === 'number' ? data.photoCount : 0,
    syncedToCloud: true,
  };
}

export function subscribeToCloudParcels(
  uid: string,
  onChange: (parcels: LandParcel[]) => void,
  onError?: (error: unknown) => void
): () => void {
  const myMap = new Map<string, LandParcel>();
  const sharedMap = new Map<string, LandParcel>();

  const emit = () => {
    const merged = new Map<string, LandParcel>();
    for (const [id, parcel] of sharedMap.entries()) {
      merged.set(id, parcel);
    }
    for (const [id, parcel] of myMap.entries()) {
      merged.set(id, parcel);
    }
    const list = Array.from(merged.values()).sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt)
    );
    onChange(list);
  };

  const myQuery = query(collection(db, 'parcels'), where('uid', '==', uid));
  const sharedQuery = query(
    collection(db, 'parcels'),
    where('isShared', '==', true)
  );

  const unsubMine = onSnapshot(
    myQuery,
    (snap) => {
      myMap.clear();
      snap.forEach((d) => {
        const parsed = fromFirestoreParcel(d.data() as FirestoreParcelDoc);
        myMap.set(parsed.id, parsed);
      });
      emit();
    },
    (err) => {
      if (onError) onError(err);
      else handleFirestoreError(err, OperationType.LIST, 'parcels (mine)');
    }
  );

  const unsubShared = onSnapshot(
    sharedQuery,
    (snap) => {
      sharedMap.clear();
      snap.forEach((d) => {
        const parsed = fromFirestoreParcel(d.data() as FirestoreParcelDoc);
        sharedMap.set(parsed.id, parsed);
      });
      emit();
    },
    (err) => {
      if (onError) onError(err);
      else handleFirestoreError(err, OperationType.LIST, 'parcels (shared)');
    }
  );

  return () => {
    unsubMine();
    unsubShared();
  };
}

export async function upsertParcelToCloud(
  parcel: LandParcel,
  uid: string
): Promise<void> {
  const parcelId = sanitizeFirestoreId(parcel.id);
  const path = `parcels/${parcelId}`;
  const ref = doc(db, 'parcels', parcelId);

  const cleanName = (parcel.name || 'Bidang Tanah').trim().slice(0, 120) || 'Bidang Tanah';
  const cleanCrop = (parcel.targetCrop || 'Singkong').trim().slice(0, 80) || 'Singkong';
  const cleanCoords = toFirestoreCoordinates(parcel.coordinates);
  const cleanSamples = toFirestoreSamples(parcel.samples);
  const cleanPhotoCount = Math.max(0, Math.min(12, Math.round(parcel.photoCount ?? 0)));
  const cleanSource: FirestoreParcelDoc['source'] =
    parcel.source === 'drawn' ||
    parcel.source === 'auto_points' ||
    parcel.source === 'imported' ||
    parcel.source === 'gps_walk'
      ? parcel.source
      : 'drawn';

  let existingSnap;
  try {
    existingSnap = await getDoc(ref);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }

  if (!existingSnap.exists()) {
    const docPayload: Record<string, unknown> = {
      id: parcelId,
      uid,
      name: cleanName,
      targetCrop: cleanCrop,
      coordinates: cleanCoords,
      samples: cleanSamples,
      source: cleanSource,
      syncedToSheet: Boolean(parcel.syncedToSheet),
      isShared: Boolean(parcel.isShared),
      photoCount: cleanPhotoCount,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (parcel.owner && parcel.owner.trim()) {
      docPayload.owner = parcel.owner.trim().slice(0, 120);
    }
    if (
      typeof parcel.elevationMdpl === 'number' &&
      Number.isFinite(parcel.elevationMdpl)
    ) {
      docPayload.elevationMdpl = Math.max(-100, Math.min(5000, parcel.elevationMdpl));
    }
    try {
      await setDoc(ref, docPayload);
      return;
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }
  }

  const existingData = existingSnap.data() as FirestoreParcelDoc;
  if (existingData.uid !== uid) {
    return; // Read-only shared parcel owned by another user
  }

  try {
    // Action 2: geometry / samples update
    const geomPayload: Record<string, unknown> = {
      coordinates: cleanCoords,
      samples: cleanSamples,
      source: cleanSource,
      syncedToSheet: Boolean(parcel.syncedToSheet),
      updatedAt: serverTimestamp(),
    };
    if (
      typeof parcel.elevationMdpl === 'number' &&
      Number.isFinite(parcel.elevationMdpl)
    ) {
      geomPayload.elevationMdpl = Math.max(-100, Math.min(5000, parcel.elevationMdpl));
    }
    await updateDoc(ref, geomPayload);

    // Check if metadata changed -> Action 1
    const metaChanged =
      existingData.name !== cleanName ||
      existingData.targetCrop !== cleanCrop ||
      (existingData.owner ?? '') !== (parcel.owner?.trim().slice(0, 120) ?? '') ||
      Boolean(existingData.isShared) !== Boolean(parcel.isShared);

    if (metaChanged) {
      const metaPayload: Record<string, unknown> = {
        name: cleanName,
        targetCrop: cleanCrop,
        isShared: Boolean(parcel.isShared),
        syncedToSheet: Boolean(parcel.syncedToSheet),
        updatedAt: serverTimestamp(),
      };
      if (parcel.owner && parcel.owner.trim()) {
        metaPayload.owner = parcel.owner.trim().slice(0, 120);
      }
      await updateDoc(ref, metaPayload);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function toggleParcelSharingInCloud(
  parcelId: string,
  uid: string,
  nextShared: boolean
): Promise<void> {
  const safeId = sanitizeFirestoreId(parcelId);
  const path = `parcels/${safeId}`;
  try {
    const batch = writeBatch(db);
    const parcelRef = doc(db, 'parcels', safeId);
    batch.update(parcelRef, {
      isShared: nextShared,
      updatedAt: serverTimestamp(),
    });

    const photosSnap = await getDocs(
      query(
        collection(db, 'parcels', safeId, 'photos'),
        where('uid', '==', uid)
      )
    );
    photosSnap.forEach((pDoc) => {
      batch.update(pDoc.ref, {isShared: nextShared});
    });

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteParcelFromCloud(
  parcelId: string,
  uid: string
): Promise<void> {
  const safeId = sanitizeFirestoreId(parcelId);
  const path = `parcels/${safeId}`;
  try {
    const photosSnap = await getDocs(
      query(
        collection(db, 'parcels', safeId, 'photos'),
        where('uid', '==', uid)
      )
    );
    for (const pDoc of photosSnap.docs) {
      await deleteDoc(pDoc.ref);
    }
    await deleteDoc(doc(db, 'parcels', safeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function subscribeToParcelPhotos(
  parcelId: string,
  uid: string,
  isOwnedByUser: boolean,
  onChange: (photos: ParcelPhoto[]) => void,
  onError?: (error: unknown) => void
): () => void {
  const safeId = sanitizeFirestoreId(parcelId);
  const path = `parcels/${safeId}/photos`;
  const photosQuery = isOwnedByUser
    ? query(collection(db, 'parcels', safeId, 'photos'), where('uid', '==', uid))
    : query(
        collection(db, 'parcels', safeId, 'photos'),
        where('isShared', '==', true)
      );

  return onSnapshot(
    photosQuery,
    (snap) => {
      const list: ParcelPhoto[] = snap.docs
        .map((d) => {
          const data = d.data() as FirestorePhotoDoc;
          return {
            id: data.id,
            parcelId: data.parcelId,
            uid: data.uid,
            caption: data.caption,
            dataUrl: data.dataUrl,
            takenAt: data.takenAt,
            lat: data.lat,
            lon: data.lon,
            isShared: data.isShared,
          };
        })
        .sort((a, b) => b.takenAt.localeCompare(a.takenAt));
      onChange(list);
    },
    (err) => {
      if (onError) onError(err);
      else handleFirestoreError(err, OperationType.LIST, path);
    }
  );
}

export async function addParcelPhotoToCloud(
  parcel: LandParcel,
  uid: string,
  photo: {
    caption: string;
    dataUrl: string;
    lat?: number;
    lon?: number;
  },
  currentPhotoCount: number
): Promise<ParcelPhoto> {
  const safeParcelId = sanitizeFirestoreId(parcel.id);
  const photoId = `photo-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const path = `parcels/${safeParcelId}/photos/${photoId}`;
  const takenAt = new Date().toISOString();

  // Ensure parent parcel exists in cloud first
  await upsertParcelToCloud(parcel, uid);

  const cleanCaption = photo.caption.trim().slice(0, 200);
  const isShared = Boolean(parcel.isShared);
  const nextCount = Math.min(12, Math.max(1, currentPhotoCount + 1));

  try {
    const batch = writeBatch(db);
    const photoRef = doc(db, 'parcels', safeParcelId, 'photos', photoId);
    const parcelRef = doc(db, 'parcels', safeParcelId);

    const payload: Record<string, unknown> = {
      id: photoId,
      parcelId: safeParcelId,
      uid,
      caption: cleanCaption,
      dataUrl: photo.dataUrl,
      takenAt,
      isShared,
      createdAt: serverTimestamp(),
    };
    if (typeof photo.lat === 'number' && Number.isFinite(photo.lat)) {
      payload.lat = Number(photo.lat.toFixed(6));
    }
    if (typeof photo.lon === 'number' && Number.isFinite(photo.lon)) {
      payload.lon = Number(photo.lon.toFixed(6));
    }

    batch.set(photoRef, payload);
    batch.update(parcelRef, {
      photoCount: nextCount,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();

    return {
      id: photoId,
      parcelId: safeParcelId,
      uid,
      caption: cleanCaption,
      dataUrl: photo.dataUrl,
      takenAt,
      lat: photo.lat,
      lon: photo.lon,
      isShared,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteParcelPhotoFromCloud(
  parcelId: string,
  photoId: string,
  nextPhotoCount: number
): Promise<void> {
  const safeParcelId = sanitizeFirestoreId(parcelId);
  const safePhotoId = sanitizeFirestoreId(photoId);
  const path = `parcels/${safeParcelId}/photos/${safePhotoId}`;

  try {
    const batch = writeBatch(db);
    const photoRef = doc(db, 'parcels', safeParcelId, 'photos', safePhotoId);
    const parcelRef = doc(db, 'parcels', safeParcelId);
    batch.delete(photoRef);
    batch.update(parcelRef, {
      photoCount: Math.max(0, Math.min(12, nextPhotoCount)),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
