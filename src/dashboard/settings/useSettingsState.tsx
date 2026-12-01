import { useEffect, useMemo, useRef, useState } from 'react';
import { doc, onSnapshot } from 'firebase/firestore';
import { getMetadata, getStorage, ref } from 'firebase/storage';
import app, { db } from '../../lib/firebase';
import { AlertType } from '../../ui/Alert';
import { timeZoneOptions } from '../../lib/timezones';
import { parkCalendarReturn } from '../../lib/calendarReturn';
import { createImage, type CropArea } from '../../lib/cropImage';
import useTheme from '../../hooks/useTheme';
import { zoneLabel } from './zone';

export const DEFAULT_HERO_URL = "https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?auto=format&fit=crop&w=1200&q=80";
// Local Storage handle (lazy Dashboard chunk) - keeps firebase/storage out of eager.
export const storage = getStorage(app);
// Replaced failing ui-avatars.com with a local icon-based placeholder logic


/** The browser's own zone, "UTC" when it can't say. */
export const browserZone = (): string => {
    try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; } catch { return 'UTC'; }
};

export const isValidContactEmail = (s: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s.trim());

export interface StackItem {
    id: string;
    name: string;
    icon: string;
}

/* "Projects Being Handled" is managed in the Treasury page (TreasuryTab); a backend
   trigger keeps its public subset in Settings/HandledProjects. */


export type SettingsTabId = 'availability' | 'stack' | 'account' | 'calendar' | 'mcp';

export function useSettingsState() {
    const [isLoading, setIsLoading] = useState(false);

    // Back from connecting Google Calendar: open on that panel to show how it went.
    const [activeTab, setActiveTab] = useState<SettingsTabId>(() => (parkCalendarReturn() ? 'calendar' : 'availability'));
    const [availability, setAvailability] = useState(75);
    // The owner's clock as an IANA zone name (see settings/zone.ts).
    const [selectedZone, setSelectedZone] = useState(browserZone);
    const [currentTime, setCurrentTime] = useState('');

    // Stack state
    const [stackItems, setStackItems] = useState<StackItem[]>([]);
    const [stackModalOpen, setStackModalOpen] = useState(false);
    const [editingStack, setEditingStack] = useState<StackItem | null>(null);
    const [firebaseBrowserOpen, setFirebaseBrowserOpen] = useState(false);
    const [firebaseSelectTarget, setFirebaseSelectTarget] = useState<'hero' | 'heroDark' | 'profile' | null>(null);

    // Confirmation Modal State
    const [confirmConfig, setConfirmConfig] = useState<{
        isOpen: boolean;
        title: string;
        message: string;
        onConfirm: () => void;
        type?: 'danger' | 'warning' | 'info';
    }>({
        isOpen: false,
        title: '',
        message: '',
        onConfirm: () => { }
    });

    const [heroImagePreview, setHeroImagePreview] = useState<string>(DEFAULT_HERO_URL);
    const [heroImageFile, setHeroImageFile] = useState<File | null>(null);
    const [heroImageDirty, setHeroImageDirty] = useState(false);
    const heroImageInputRef = useRef<HTMLInputElement>(null);

    // Dark mode hero image
    const [heroImagePreviewDark, setHeroImagePreviewDark] = useState<string>('');
    const [heroImageFileDark, setHeroImageFileDark] = useState<File | null>(null);
    const [heroImageDirtyDark, setHeroImageDirtyDark] = useState(false);
    const heroImageInputRefDark = useRef<HTMLInputElement>(null);

    // Which hero image the single uploader is currently editing (light / dark)
    const [heroImageMode, setHeroImageMode] = useState<'light' | 'dark'>('light');

    // Max upload size for hero images (matches "Max 2MB" helper text)
    const HERO_MAX_BYTES = 2 * 1024 * 1024;

    const [profileImagePreview, setProfileImagePreview] = useState<string>('');
    const [profileImageFile, setProfileImageFile] = useState<File | null>(null);
    const profileImageInputRef = useRef<HTMLInputElement>(null);

    // Profile info state (editable)
    const [profileName, setProfileName] = useState<string>('Your Name');
    const [profileTitle, setProfileTitle] = useState<string>('Job Title');
    const [socialLinks, setSocialLinks] = useState<{ name: string; url: string }[]>([]);
    const [newLinkName, setNewLinkName] = useState('');
    const [newLinkUrl, setNewLinkUrl] = useState('');
    // Public contact email (Settings/Account.Email): shown first among the links on /book
    // and used by the CV.
    const [contactEmail, setContactEmail] = useState('');
    const [isEditingProfile, setIsEditingProfile] = useState(false);

    // For immediate revert on Cancel
    const [profileBackup, setProfileBackup] = useState<{ name: string; title: string } | null>(null);

    // Profile image resolution & size display (same behavior as hero)
    const [profileImageResolution, setProfileImageResolution] = useState<string>('');
    const [profileImageSize, setProfileImageSize] = useState<string>('');
    const [profileImageSizeLoading, setProfileImageSizeLoading] = useState(false);

    // Backup & upload state for profile image (supports immediate revert / save)
    const [profileImageBackupPreview, setProfileImageBackupPreview] = useState<string | null>(null);
    const [profileImageBackupFile, setProfileImageBackupFile] = useState<File | null>(null);
    const [profileImageDirty, setProfileImageDirty] = useState(false);
    const [profileInfoDirty, setProfileInfoDirty] = useState(false);
    const [profileImageUploading, setProfileImageUploading] = useState(false);

    // Hero image resolution & size display
    const [heroImageResolution, setHeroImageResolution] = useState<string>('');
    const [heroImageSize, setHeroImageSize] = useState<string>('');
    const [heroImageSizeLoading, setHeroImageSizeLoading] = useState(false);

    // Dark hero image resolution & size display
    const [heroImageResolutionDark, setHeroImageResolutionDark] = useState<string>('');
    const [heroImageSizeDark, setHeroImageSizeDark] = useState<string>('');
    const [heroImageSizeLoadingDark, setHeroImageSizeLoadingDark] = useState(false);

    const handleTabChange = (newTab: SettingsTabId) => {
        setActiveTab(newTab);
    };

    const formatBytes = (bytes: number) => {
        if (bytes === 0) return '0 B';
        const k = 1024;
        const sizes = ['B', 'KB', 'MB', 'GB'];
        const i = Math.floor(Math.log(bytes) / Math.log(k));
        return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
    };

    const sizeFromDataUrl = (dataUrl: string) => {
        // data:[<mediatype>][;base64],<data>
        const base64 = dataUrl.split(',')[1] || '';
        const padding = (base64.match(/=+$/) || [''])[0].length;
        const base64Length = base64.length;
        const bytes = Math.round((base64Length * 3) / 4) - padding;
        return bytes;
    };

    // Clear the measured values the moment the preview changes (including to none), during
    // render rather than in the effect below - that way stale numbers from the previous
    // image never show while the new one is being measured asynchronously.
    const [measuredHeroPreview, setMeasuredHeroPreview] = useState(heroImagePreview);
    if (measuredHeroPreview !== heroImagePreview) {
        setMeasuredHeroPreview(heroImagePreview);
        setHeroImageResolution('');
        setHeroImageSize('');
    }

    useEffect(() => {
        if (!heroImagePreview) return;

        // resolution check (try without crossOrigin first to avoid noise)
        const checkRes = async () => {
            try {
                const img = await createImage(heroImagePreview, false);
                setHeroImageResolution(`${img.naturalWidth}×${img.naturalHeight}`);
            } catch {
                setHeroImageResolution('');
            }
        };
        checkRes();

        // size
        (async () => {
            setHeroImageSizeLoading(true);
            try {
                if (heroImageFile) {
                    setHeroImageSize(formatBytes(heroImageFile.size));
                } else if (heroImagePreview.startsWith('data:')) {
                    const bytes = sizeFromDataUrl(heroImagePreview);
                    setHeroImageSize(formatBytes(bytes));
                } else if (heroImagePreview.startsWith('http')) {
                    // try to get metadata which is safer than fetch() for CORS
                    try {
                        // Only try getMetadata if it looks like a Firebase URL
                        if (heroImagePreview.includes('firebasestorage.googleapis.com')) {
                            const fileRef = ref(storage, heroImagePreview);
                            const metadata = await getMetadata(fileRef);
                            setHeroImageSize(formatBytes(metadata.size));
                        } else {
                            // Fallback to fetch for non-firebase URLs
                            throw new Error('Not a firebase URL');
                        }
                    } catch {
                        // Only try fetch if getMetadata failed and it's not a local file
                        try {
                            const res = await fetch(heroImagePreview, { method: 'GET' });
                            if (res.ok) {
                                const blob = await res.blob();
                                setHeroImageSize(formatBytes(blob.size));
                            }
                        } catch {
                            setHeroImageSize('');
                        }
                    }
                } else {
                    setHeroImageSize('');
                }
            } catch {
                // ignore errors, just don't show size
                setHeroImageSize('');
            } finally {
                setHeroImageSizeLoading(false);
            }
        })();

        return () => {
        };
    }, [heroImagePreview, heroImageFile]);

    // Dark hero: resolution & size display (cleared during render, measured in the effect)
    const [measuredHeroPreviewDark, setMeasuredHeroPreviewDark] = useState(heroImagePreviewDark);
    if (measuredHeroPreviewDark !== heroImagePreviewDark) {
        setMeasuredHeroPreviewDark(heroImagePreviewDark);
        setHeroImageResolutionDark('');
        setHeroImageSizeDark('');
    }

    useEffect(() => {
        if (!heroImagePreviewDark) return;

        const checkRes = async () => {
            try {
                const img = await createImage(heroImagePreviewDark, false);
                setHeroImageResolutionDark(`${img.naturalWidth}×${img.naturalHeight}`);
            } catch {
                setHeroImageResolutionDark('');
            }
        };
        checkRes();

        (async () => {
            setHeroImageSizeLoadingDark(true);
            try {
                if (heroImageFileDark) {
                    setHeroImageSizeDark(formatBytes(heroImageFileDark.size));
                } else if (heroImagePreviewDark.startsWith('data:')) {
                    const bytes = sizeFromDataUrl(heroImagePreviewDark);
                    setHeroImageSizeDark(formatBytes(bytes));
                } else if (heroImagePreviewDark.startsWith('http')) {
                    try {
                        if (heroImagePreviewDark.includes('firebasestorage.googleapis.com')) {
                            const fileRef = ref(storage, heroImagePreviewDark);
                            const metadata = await getMetadata(fileRef);
                            setHeroImageSizeDark(formatBytes(metadata.size));
                        } else {
                            throw new Error('Not a firebase URL');
                        }
                    } catch {
                        try {
                            const res = await fetch(heroImagePreviewDark, { method: 'GET' });
                            if (res.ok) {
                                const blob = await res.blob();
                                setHeroImageSizeDark(formatBytes(blob.size));
                            }
                        } catch {
                            setHeroImageSizeDark('');
                        }
                    }
                } else {
                    setHeroImageSizeDark('');
                }
            } catch {
                setHeroImageSizeDark('');
            } finally {
                setHeroImageSizeLoadingDark(false);
            }
        })();
    }, [heroImagePreviewDark, heroImageFileDark]);

    // profile image resolution & size (cleared during render, measured in the effect)
    const [measuredProfilePreview, setMeasuredProfilePreview] = useState(profileImagePreview);
    if (measuredProfilePreview !== profileImagePreview) {
        setMeasuredProfilePreview(profileImagePreview);
        setProfileImageResolution('');
        setProfileImageSize('');
    }

    useEffect(() => {
        if (!profileImagePreview) return;

        // resolution check (try without crossOrigin first to avoid noise)
        const checkRes = async () => {
            try {
                const img = await createImage(profileImagePreview, false);
                setProfileImageResolution(`${img.naturalWidth}×${img.naturalHeight}`);
            } catch {
                setProfileImageResolution('');
            }
        };
        checkRes();

        (async () => {
            setProfileImageSizeLoading(true);
            try {
                if (profileImageFile) {
                    setProfileImageSize(formatBytes(profileImageFile.size));
                } else if (profileImagePreview.startsWith('data:')) {
                    const bytes = sizeFromDataUrl(profileImagePreview);
                    setProfileImageSize(formatBytes(bytes));
                } else if (profileImagePreview.startsWith('http')) {
                    // try to get metadata which is safer than fetch() for CORS
                    try {
                        // Only try getMetadata if it looks like a Firebase URL
                        if (profileImagePreview.includes('firebasestorage.googleapis.com')) {
                            const fileRef = ref(storage, profileImagePreview);
                            const metadata = await getMetadata(fileRef);
                            setProfileImageSize(formatBytes(metadata.size));
                        } else {
                            // Fallback to fetch for non-firebase URLs
                            throw new Error('Not a firebase URL');
                        }
                    } catch {
                        try {
                            const res = await fetch(profileImagePreview, { method: 'GET' });
                            if (res.ok) {
                                const blob = await res.blob();
                                setProfileImageSize(formatBytes(blob.size));
                            }
                        } catch {
                            setProfileImageSize('');
                        }
                    }
                } else {
                    setProfileImageSize('');
                }
            } catch {
                setProfileImageSize('');
            } finally {
                setProfileImageSizeLoading(false);
            }
        })();

        return () => {
        };
    }, [profileImagePreview, profileImageFile]);

    // Load profile and hero info from Firestore.
    // Dirty flags (heroImageDirty / heroImageDirtyDark) prevent the snapshot from
    // clobbering unsaved local changes - including changes made via the Firebase browser
    // (where heroImageFile is null but a new URL was selected).
    useEffect(() => {
        const unsubscribe = onSnapshot(doc(db, 'Settings', 'Account'), (snap) => {
            if (snap.exists()) {
                const data = snap.data();
                if (data.imageUrl && !profileImageDirty) setProfileImagePreview(data.imageUrl);
                if (data.heroImageUrl && !heroImageDirty) setHeroImagePreview(data.heroImageUrl);
                if (data.heroImageUrlDark !== undefined && !heroImageDirtyDark) {
                    setHeroImagePreviewDark(data.heroImageUrlDark || '');
                }
                if (data.name && !isEditingProfile && !profileInfoDirty) setProfileName(data.name);
                if (data.title && !isEditingProfile && !profileInfoDirty) setProfileTitle(data.title);
                if (!isEditingProfile && !profileInfoDirty) setContactEmail(typeof data.Email === 'string' ? data.Email : '');
                if (data['Social Links'] && !isEditingProfile && !profileInfoDirty) {
                    const links = Object.entries(data['Social Links']).map(([name, url]) => ({
                        name,
                        url: url as string
                    }));
                    setSocialLinks(links);
                }
            }
        }, (err) => {
            console.error('Error fetching account settings', err);
        });
        return () => unsubscribe();
    }, [profileImageDirty, isEditingProfile, profileInfoDirty, heroImageDirty, heroImageDirtyDark]);

    // Cropper State
    const [crop, setCrop] = useState({ x: 0, y: 0 });
    const [zoom, setZoom] = useState(1);
    const [croppedAreaPixels, setCroppedAreaPixels] = useState<CropArea | null>(null);
    const [isCropping, setIsCropping] = useState(false);
    const [originalImageSrc, setOriginalImageSrc] = useState<string | null>(null);

    // Detect dark mode to adjust cropper background
    const isDark = useTheme();

    // Custom Alert State
    const [alert, setAlert] = useState<{ show: boolean; type: AlertType; message: string }>({
        show: false,
        type: 'success',
        message: ''
    });

    // Guard to prevent duplicate alerts from rapidly repeating
    const lastAlertRef = useRef<{ message: string; type: AlertType; t: number } | null>(null);
    const alertTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    // `force` replaces an alert already on screen instead of being dropped for it - used
    // for Apply's outcome, which the owner must always see.
    const safeSetAlert = (next: { show: boolean; type: AlertType; message: string; duration?: number; force?: boolean }) => {
        const duration = typeof next.duration === 'number' ? next.duration : 4000; // default 4s
        if (next.show) {
            // If an alert is already visible, suppress new alerts to ensure only one is shown
            if (alert.show && !next.force) return;

            const last = lastAlertRef.current;
            if (last && last.message === next.message && last.type === next.type && (Date.now() - last.t) < duration) {
                return; // duplicate within cooldown, ignore
            }
            lastAlertRef.current = { message: next.message, type: next.type, t: Date.now() };
            setAlert({ show: true, type: next.type, message: next.message });
            if (alertTimerRef.current) clearTimeout(alertTimerRef.current);
            alertTimerRef.current = null;
            if (duration > 0) {
                alertTimerRef.current = setTimeout(() => {
                    setAlert(prev => ({ ...prev, show: false }));
                    lastAlertRef.current = null;
                }, duration);
            }
        } else {
            // explicit hide - clear ref and state
            lastAlertRef.current = null;
            setAlert({ show: false, type: next.type, message: next.message });
        }
    };

    // Track unsaved changes
    const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);

    // Every named zone, labelled with today's offset. A saved zone this browser doesn't
    // list (an alias) is still shown, so the picker never opens blank.
    const [openedAt] = useState(() => Date.now());
    const zoneOptions = useMemo(() => timeZoneOptions(), []);
    const zoneNames = useMemo(() => zoneOptions.map(o => o.value), [zoneOptions]);
    const zonePickerOptions = zoneOptions.some(o => o.value === selectedZone)
        ? zoneOptions
        : [{ value: selectedZone, label: zoneLabel(selectedZone, openedAt) }, ...zoneOptions];

    return {
        isLoading,
        setIsLoading,
        activeTab,
        availability,
        setAvailability,
        selectedZone,
        setSelectedZone,
        currentTime,
        setCurrentTime,
        stackItems,
        setStackItems,
        stackModalOpen,
        setStackModalOpen,
        editingStack,
        setEditingStack,
        firebaseBrowserOpen,
        setFirebaseBrowserOpen,
        firebaseSelectTarget,
        setFirebaseSelectTarget,
        confirmConfig,
        setConfirmConfig,
        heroImagePreview,
        setHeroImagePreview,
        heroImageFile,
        setHeroImageFile,
        heroImageDirty,
        setHeroImageDirty,
        heroImageInputRef,
        heroImagePreviewDark,
        setHeroImagePreviewDark,
        heroImageFileDark,
        setHeroImageFileDark,
        heroImageDirtyDark,
        setHeroImageDirtyDark,
        heroImageInputRefDark,
        heroImageMode,
        setHeroImageMode,
        HERO_MAX_BYTES,
        profileImagePreview,
        setProfileImagePreview,
        profileImageFile,
        setProfileImageFile,
        profileImageInputRef,
        profileName,
        setProfileName,
        profileTitle,
        setProfileTitle,
        socialLinks,
        setSocialLinks,
        newLinkName,
        setNewLinkName,
        newLinkUrl,
        setNewLinkUrl,
        contactEmail,
        setContactEmail,
        isEditingProfile,
        setIsEditingProfile,
        profileBackup,
        setProfileBackup,
        profileImageResolution,
        profileImageSize,
        profileImageSizeLoading,
        profileImageBackupPreview,
        setProfileImageBackupPreview,
        profileImageBackupFile,
        setProfileImageBackupFile,
        profileImageDirty,
        setProfileImageDirty,
        setProfileInfoDirty,
        profileImageUploading,
        setProfileImageUploading,
        heroImageResolution,
        heroImageSize,
        heroImageSizeLoading,
        heroImageResolutionDark,
        heroImageSizeDark,
        heroImageSizeLoadingDark,
        handleTabChange,
        formatBytes,
        crop,
        setCrop,
        zoom,
        setZoom,
        croppedAreaPixels,
        setCroppedAreaPixels,
        isCropping,
        setIsCropping,
        originalImageSrc,
        setOriginalImageSrc,
        isDark,
        alert,
        safeSetAlert,
        hasUnsavedChanges,
        setHasUnsavedChanges,
        zoneNames,
        zonePickerOptions,
    };
}

export type SettingsStateBase = ReturnType<typeof useSettingsState>;
