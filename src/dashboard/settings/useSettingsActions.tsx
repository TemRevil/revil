import { useCallback, useEffect } from 'react';
import { CalendarDays, Code, Plug, Sliders, User } from 'lucide-react';
import { deleteField, doc, getDoc, onSnapshot, setDoc, updateDoc } from 'firebase/firestore';
import { deleteObject, getDownloadURL, ref, uploadBytes } from 'firebase/storage';
import { db } from '../../lib/firebase';
import { offsetAt } from '../../lib/bookingRules';
import { StackItemData } from './StackItemForm';
import { type CropArea, getCroppedImg, readFileAsDataUrl } from '../../lib/cropImage';
import { type SaveOutcome, staleHeroPath, summarizeApply } from './apply';
import { initialZone, zoneLabel } from './zone';
import { browserZone, DEFAULT_HERO_URL, type SettingsStateBase, type StackItem, storage } from './useSettingsState';

export function useSettingsActions(s: SettingsStateBase) {
    const {
        setIsLoading,
        availability,
        setAvailability,
        selectedZone,
        setSelectedZone,
        setCurrentTime,
        stackItems,
        setStackItems,
        setStackModalOpen,
        setEditingStack,
        setConfirmConfig,
        heroImagePreview,
        setHeroImagePreview,
        heroImageFile,
        setHeroImageFile,
        heroImageDirty,
        setHeroImageDirty,
        heroImagePreviewDark,
        setHeroImagePreviewDark,
        heroImageFileDark,
        setHeroImageFileDark,
        heroImageDirtyDark,
        setHeroImageDirtyDark,
        HERO_MAX_BYTES,
        profileImagePreview,
        setProfileImagePreview,
        profileImageFile,
        setProfileImageFile,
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
        profileImageBackupPreview,
        setProfileImageBackupPreview,
        profileImageBackupFile,
        setProfileImageBackupFile,
        profileImageDirty,
        setProfileImageDirty,
        setProfileInfoDirty,
        setProfileImageUploading,
        formatBytes,
        croppedAreaPixels,
        setCroppedAreaPixels,
        isCropping,
        setIsCropping,
        originalImageSrc,
        setOriginalImageSrc,
        safeSetAlert,
        setHasUnsavedChanges,
        zoneNames,
    } = s;
    // Every save below reports how it went ('saved' / 'skipped' / 'failed') rather than
    // swallowing a failure, so Apply can tell the owner exactly what was stored. With
    // `silent` (Apply) they leave the alert to Apply's summary.
    const handleSaveAvailability = async (silent = false): Promise<SaveOutcome> => {
        try {
            const payload = {
                'Current Availability': `${availability}%`,
                // The zone name is what booking, Canary and the MCP follow (it keeps up
                // with daylight saving); "Current Time" keeps today's offset for anything
                // that still reads the label.
                'timeZone': selectedZone,
                'Current Time': zoneLabel(selectedZone, Date.now()),
                'availabilityPercent': availability,
                // Nothing reads the old numeric offset any more; removed so it can't disagree.
                'timezoneOffset': deleteField()
            };

            // merge:true so the working days/hours stored on the same doc survive.
            await setDoc(doc(db, 'Settings', 'Availability'), payload, { merge: true });
            return 'saved';
        } catch (error) {
            console.error("Error saving availability:", error);
            if (!silent) safeSetAlert({ show: true, type: 'error', message: 'Failed to save availability settings' });
            return 'failed';
        }
    };

    /** "png" from "photo.PNG"; a name without an extension gets "img". */
    const extOf = (file: File) => /\.([A-Za-z0-9]+)$/.exec(file.name)?.[1].toLowerCase() || 'img';

    // A hero upload is stored as Hero.image.<ext>, so a new type lands at a new path; the
    // file it replaces is deleted once the new URL is saved (best effort - a leftover is
    // only clutter, never shown).
    const removeStaleHero = (previous: unknown, current: string | null, variant: 'light' | 'dark') => {
        const stale = staleHeroPath(typeof previous === 'string' ? previous : null, current, variant);
        if (stale) deleteObject(ref(storage, stale)).catch(e => console.warn('Could not delete the replaced hero image', stale, e));
    };

    const handleSaveHeroImage = async (silent = false): Promise<SaveOutcome> => {
        // Only save if the user actually changed it
        if (!heroImageDirty) return 'skipped';
        if (!heroImageFile && !heroImagePreview) return 'skipped';

        try {
            setIsLoading(true);
            const accountRef = doc(db, 'Settings', 'Account');

            let url: string;
            if (heroImageFile) {
                const storageRef = ref(storage, `src/imgs/Settings/Hero.image.${extOf(heroImageFile)}`);
                await uploadBytes(storageRef, heroImageFile);
                url = await getDownloadURL(storageRef);
            } else if (heroImagePreview && heroImagePreview.startsWith('http')) {
                // Selected from Firebase / remote URL - just persist the URL
                url = heroImagePreview;
            } else {
                // Local data URL without a file - nothing to upload to storage
                return 'skipped';
            }

            const previous = (await getDoc(accountRef)).data()?.heroImageUrl;
            await setDoc(accountRef, { heroImageUrl: url }, { merge: true });
            removeStaleHero(previous, url, 'light');
            setHeroImageFile(null);
            setHeroImageDirty(false);
            if (!silent) safeSetAlert({ show: true, type: 'success', message: 'Hero image updated!', duration: 3000 });
            return 'saved';
        } catch (error) {
            console.error("Error updating hero image:", error);
            if (!silent) safeSetAlert({ show: true, type: 'error', message: 'Failed to update hero image.' });
            return 'failed';
        } finally {
            setIsLoading(false);
        }
    };

    const handleSaveHeroImageDark = async (silent = false): Promise<SaveOutcome> => {
        if (!heroImageDirtyDark) return 'skipped';
        const accountRef = doc(db, 'Settings', 'Account');

        // Allow saving even if empty (user wants to clear the dark variant)
        if (!heroImageFileDark && !heroImagePreviewDark) {
            try {
                const previous = (await getDoc(accountRef)).data()?.heroImageUrlDark;
                // setDoc + merge is safer than updateDoc - works even if the field
                // or doc didn't exist before. deleteField() removes the value.
                await setDoc(accountRef, { heroImageUrlDark: deleteField() }, { merge: true });
                removeStaleHero(previous, null, 'dark');
                setHeroImageDirtyDark(false);
                if (!silent) safeSetAlert({ show: true, type: 'success', message: 'Dark hero image cleared.', duration: 3000 });
                return 'saved';
            } catch (error) {
                console.error('Error clearing dark hero image:', error);
                if (!silent) safeSetAlert({ show: true, type: 'error', message: 'Failed to clear dark hero image.' });
                return 'failed';
            }
        }

        try {
            setIsLoading(true);

            let url: string;
            if (heroImageFileDark) {
                const storageRef = ref(storage, `src/imgs/Settings/Hero.image.dark.${extOf(heroImageFileDark)}`);
                await uploadBytes(storageRef, heroImageFileDark);
                url = await getDownloadURL(storageRef);
            } else if (heroImagePreviewDark && heroImagePreviewDark.startsWith('http')) {
                url = heroImagePreviewDark;
            } else {
                return 'skipped';
            }

            const previous = (await getDoc(accountRef)).data()?.heroImageUrlDark;
            await setDoc(accountRef, { heroImageUrlDark: url }, { merge: true });
            removeStaleHero(previous, url, 'dark');
            setHeroImageFileDark(null);
            setHeroImageDirtyDark(false);
            if (!silent) safeSetAlert({ show: true, type: 'success', message: 'Dark hero image updated!', duration: 3000 });
            return 'saved';
        } catch (error) {
            console.error("Error updating dark hero image:", error);
            if (!silent) safeSetAlert({ show: true, type: 'error', message: 'Failed to update dark hero image.' });
            return 'failed';
        } finally {
            setIsLoading(false);
        }
    };

    // Saves every staged section and reports exactly what stored. A section that failed
    // keeps its staged changes, and Apply stays available to retry it.
    const handleApplyAll = async () => {
        setIsLoading(true);
        try {
            // If user is still cropping, finalize the crop first
            if (isCropping) {
                await handleCropSave();
            }

            const [availabilityR, heroR, heroDarkR, profileImageR, profileInfoR] = await Promise.all([
                handleSaveAvailability(true),
                handleSaveHeroImage(true),
                handleSaveHeroImageDark(true),
                handleSaveProfileImage(true),
                handleSaveProfileInfo(true)
            ]);
            const summary = summarizeApply([
                ['availability', availabilityR],
                ['hero image', heroR],
                ['dark hero image', heroDarkR],
                ['profile image', profileImageR],
                ['profile details', profileInfoR],
            ]);

            if (profileInfoR === 'saved') setProfileInfoDirty(false);
            setHasUnsavedChanges(!summary.ok);
            safeSetAlert({ show: true, force: true, type: summary.ok ? 'success' : 'error', message: summary.message, duration: summary.ok ? 3000 : 8000 });
        } catch (error) {
            console.error("Error applying all settings:", error);
            safeSetAlert({ show: true, force: true, type: 'error', message: 'Could not apply the changes. They are still staged - try again.' });
        } finally {
            setIsLoading(false);
        }
    };

    const handleCancelAll = async () => {
        // Close any open cropper
        if (isCropping) {
            setIsCropping(false);
            setOriginalImageSrc(null);
        }

        setIsLoading(true);
        try {
            const profileSnap = await getDoc(doc(db, 'Settings', 'Account'));
            if (profileSnap.exists()) {
                const data = profileSnap.data();
                setProfileName(data.name ?? 'Your Name');
                setProfileTitle(data.title ?? 'Job Title');
                setProfileImagePreview(data.imageUrl ?? '');
                setProfileImageFile(null);
                setProfileImageBackupPreview(null);
                setProfileImageBackupFile(null);
                setProfileImageDirty(false);
                setProfileInfoDirty(false);
            }

            const heroSnap = await getDoc(doc(db, 'Settings', 'Account'));
            if (heroSnap.exists()) {
                const heroData = heroSnap.data();
                setHeroImagePreview(heroData.heroImageUrl ?? DEFAULT_HERO_URL);
                setHeroImageFile(null);
                setHeroImageDirty(false);
                setHeroImagePreviewDark(heroData.heroImageUrlDark ?? '');
                setHeroImageFileDark(null);
                setHeroImageDirtyDark(false);
            } else {
                // Even if doc fetch failed, reset dirty flags so user isn't stuck thinking changes still apply
                setHeroImageDirty(false);
                setHeroImageDirtyDark(false);
            }

            const availSnap = await getDoc(doc(db, 'Settings', 'Availability'));
            if (availSnap.exists()) {
                const availData = availSnap.data();
                if (availData.availabilityPercent !== undefined) {
                    setAvailability(availData.availabilityPercent);
                } else if (availData['Current Availability']) {
                    const percentage = parseInt(availData['Current Availability'].replace('%', ''));
                    if (!isNaN(percentage)) setAvailability(percentage);
                }

                setSelectedZone(initialZone(availData, browserZone(), zoneNames, Date.now()));
            }

            setHasUnsavedChanges(false);
            safeSetAlert({ show: true, type: 'info', message: 'All staged changes canceled.' });
        } catch (err) {
            console.error('Error cancelling changes', err);
            // Even on Firestore failure, clear dirty flags + uploads so the user
            // isn't left in a stuck "unsaved" state. The UI will sync next snapshot.
            setHeroImageDirty(false);
            setHeroImageDirtyDark(false);
            setHeroImageFile(null);
            setHeroImageFileDark(null);
            setProfileImageDirty(false);
            setProfileInfoDirty(false);
            setHasUnsavedChanges(false);
            safeSetAlert({ show: true, type: 'error', message: 'Cancel failed to reach Firestore. Local edits cleared.' });
        } finally {
            setIsLoading(false);
        }
    };





    // Update current time based on selected timezone
    useEffect(() => {
        const updateTime = () => {
            const now = new Date();
            const utcTime = now.getTime() + now.getTimezoneOffset() * 60000;
            const localTime = new Date(utcTime + offsetAt(selectedZone, now.getTime()) * 3600000);
            setCurrentTime(localTime.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true }));
        };
        updateTime();
        const interval = setInterval(updateTime, 1000);
        return () => clearInterval(interval);
    }, [selectedZone, setCurrentTime]);

    useEffect(() => {
        const unsubscribe = onSnapshot(doc(db, 'Settings', 'Availability'), (docSnapshot) => {
            if (docSnapshot.exists()) {
                const data = docSnapshot.data();

                // Parse and set availability
                if (data.availabilityPercent !== undefined) {
                    setAvailability(data.availabilityPercent);
                } else {
                    const availabilityString = data['Current Availability'] as string;
                    if (availabilityString) {
                        const percentage = parseInt(availabilityString.replace('%', ''));
                        if (!isNaN(percentage)) {
                            setAvailability(percentage);
                        }
                    }
                }

                // Parse and set timezone
                setSelectedZone(initialZone(data, browserZone(), zoneNames, Date.now()));
            }
        }, (err) => {
            const status = navigator.onLine ? "Service Blocked (ISP/Firewall)" : "Offline";
            console.warn(`[Connection] Settings sync: ${status}. Check diagnostic in lib/firebase.ts`, err);
        });
        return () => unsubscribe();
    }, [zoneNames, setAvailability, setSelectedZone]);

    // Fetch Stack Data
    useEffect(() => {
        const unsubscribe = onSnapshot(doc(db, 'Settings', 'Tech Stack'), (docSnapshot) => {
            if (docSnapshot.exists()) {
                const data = docSnapshot.data();
                const items: StackItem[] = [];
                Object.entries(data).forEach(([key, value]: [string, unknown]) => {
                    const v = value as Record<string, unknown>;
                    items.push({
                        id: key,
                        name: typeof v.Name === 'string' ? v.Name : (v.name as string) || 'Untitled',
                        icon: typeof v.Icon === 'string' ? v.Icon : (v.icon as string) || ''
                    });
                });
                // Sort by ID (assuming numeric IDs)
                items.sort((a, b) => parseInt(a.id) - parseInt(b.id));
                setStackItems(items);
            }
        }, (err) => {
            const status = navigator.onLine ? "Service Blocked (ISP/Firewall)" : "Offline";
            console.warn(`[Connection] Tech Stack sync: ${status}. Check diagnostic in lib/firebase.ts`, err);
        });
        return () => unsubscribe();
    }, [setStackItems]);

    const getAvailabilityColor = (value: number) => {
        const red = Math.round(255 * (1 - value / 100));
        const green = Math.round(255 * (value / 100));
        return `rgb(${red}, ${green}, 50)`;
    };

    const handleSaveStack = async (data: StackItemData) => {
        if (!data.name.trim() || !data.icon) return;
        setIsLoading(true);

        try {
            let id = data.id || '';
            if (!id) {
                const ids = stackItems.map(i => parseInt(i.id)).filter(n => !isNaN(n));
                const nextId = ids.length > 0 ? Math.max(...ids) + 1 : 1;
                id = nextId.toString();
            }

            let iconUrl = data.icon;
            if (data.iconFile) {
                // Prefixed with the item id so two items with the same file name never share a file;
                // "stack_" keeps them apart from tag icons, which use `${id}_` in the same folder.
                const storageRef = ref(storage, `src/svgs/stack_${id}_${data.iconFile.name}`);
                await uploadBytes(storageRef, data.iconFile);
                iconUrl = await getDownloadURL(storageRef);
            }

            const payload = {
                Name: data.name,
                Icon: iconUrl
            };

            await setDoc(doc(db, 'Settings', 'Tech Stack'), { [id]: payload }, { merge: true });

            setStackModalOpen(false);
            setEditingStack(null);
            safeSetAlert({ show: true, type: 'success', message: 'Stack item saved!', duration: 3000 });
        } catch (error) {
            console.error("Error saving stack:", error);
            safeSetAlert({ show: true, type: 'error', message: 'Failed to save stack item' });
        } finally {
            setIsLoading(false);
        }
    };

    const handleDeleteStack = (id: string) => {
        const item = stackItems.find(i => i.id === id);
        setConfirmConfig({
            isOpen: true,
            title: 'Delete Stack Item',
            message: `Are you sure you want to delete "${item?.name || id}" from your tech stack?`,
            type: 'danger',
            onConfirm: async () => {
                setIsLoading(true);
                try {
                    await updateDoc(doc(db, 'Settings', 'Tech Stack'), { [id]: deleteField() });
                    safeSetAlert({ show: true, type: 'success', message: 'Stack item deleted', duration: 3000 });
                } catch (error) {
                    console.error("Error deleting stack:", error);
                } finally {
                    setIsLoading(false);
                }
            }
        });
    };

    const closeStackModal = () => {
        setStackModalOpen(false);
        setEditingStack(null);
    };

    // Account handlers
    const handleHeroImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        // Always reset so the user can re-pick the same file later
        e.target.value = '';
        if (!file) return;
        if (!file.type.startsWith('image/')) {
            safeSetAlert({ show: true, type: 'error', message: 'Please pick an image file.' });
            return;
        }
        if (file.size > HERO_MAX_BYTES) {
            safeSetAlert({ show: true, type: 'error', message: `Image too large (${formatBytes(file.size)}). Max ${formatBytes(HERO_MAX_BYTES)}.` });
            return;
        }
        setHeroImageFile(file);
        setHeroImageDirty(true);
        const reader = new FileReader();
        reader.onload = (event) => {
            setHeroImagePreview(event.target?.result as string);
            setHasUnsavedChanges(true);
        };
        reader.readAsDataURL(file);
    };

    const handleHeroImageUploadDark = (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        e.target.value = '';
        if (!file) return;
        if (!file.type.startsWith('image/')) {
            safeSetAlert({ show: true, type: 'error', message: 'Please pick an image file.' });
            return;
        }
        if (file.size > HERO_MAX_BYTES) {
            safeSetAlert({ show: true, type: 'error', message: `Image too large (${formatBytes(file.size)}). Max ${formatBytes(HERO_MAX_BYTES)}.` });
            return;
        }
        setHeroImageFileDark(file);
        setHeroImageDirtyDark(true);
        const reader = new FileReader();
        reader.onload = (event) => {
            setHeroImagePreviewDark(event.target?.result as string);
            setHasUnsavedChanges(true);
        };
        reader.readAsDataURL(file);
    };

    const handleClearHeroImageDark = () => {
        setHeroImagePreviewDark('');
        setHeroImageFileDark(null);
        setHeroImageDirtyDark(true);
        setHasUnsavedChanges(true);
    };

    const handleProfileImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
        if (e.target.files?.[0]) {
            // keep a backup so Cancel can restore instantly
            if (!profileImageBackupPreview) {
                setProfileImageBackupPreview(profileImagePreview);
                setProfileImageBackupFile(profileImageFile);
            }

            const file = e.target.files[0];
            setOriginalImageSrc(await readFileAsDataUrl(file));
            setIsCropping(true);
            e.target.value = '';
        }
    };

    const onCropComplete = useCallback((_croppedArea: CropArea, croppedAreaPixels: CropArea) => {
        setCroppedAreaPixels(croppedAreaPixels);
    }, [setCroppedAreaPixels]);

    const handleCropSave = async () => {
        if (originalImageSrc && croppedAreaPixels) {
            try {
                setIsLoading(true);
                const croppedFile = await getCroppedImg(originalImageSrc, croppedAreaPixels);
                if (croppedFile) {
                    // Perform immediate upload to Firebase
                    const storageRef = ref(storage, `src/imgs/Settings/Profile_${Date.now()}_cropped.webp`);
                    await uploadBytes(storageRef, croppedFile);
                    const downloadURL = await getDownloadURL(storageRef);

                    // Update Firestore immediately
                    await setDoc(doc(db, 'Settings', 'Account'), { imageUrl: downloadURL }, { merge: true });

                    setProfileImagePreview(downloadURL);
                    setProfileImageFile(null);
                    setProfileImageDirty(false);
                    
                    safeSetAlert({ show: true, type: 'success', message: 'Profile image cropped and saved!', duration: 3000 });
                }
            } catch (e) {
                console.error("Crop/Save failed", e);
                safeSetAlert({ show: true, type: 'error', message: 'Failed to save cropped image.' });
            } finally {
                setIsLoading(false);
                setIsCropping(false);
                setOriginalImageSrc(null);
            }
        }
    };

    const handleSkipCrop = () => {
        if (originalImageSrc) {
            setProfileImagePreview(originalImageSrc);
            setProfileImageFile(null); // It's a remote URL, no local file to upload
            setProfileImageDirty(true);
            setHasUnsavedChanges(true);
            setIsCropping(false);
            setOriginalImageSrc(null);
        }
    };

    const handleCropCancel = () => {
        setIsCropping(false);
        setOriginalImageSrc(null);
    };

    const handleCancelProfileImageChange = () => {
        if (profileImageBackupPreview) {
            setProfileImagePreview(profileImageBackupPreview);
            setProfileImageFile(profileImageBackupFile);
        }
        setProfileImageBackupPreview(null);
        setProfileImageBackupFile(null);
        setProfileImageDirty(false);
        setHasUnsavedChanges(false);
    };

    const addSocialLink = () => {
        const name = newLinkName.trim(), url = newLinkUrl.trim();
        if (socialLinks.length >= 5 || !name || !url) return;
        setSocialLinks([...socialLinks, { name, url }]);
        setNewLinkName('');
        setNewLinkUrl('');
        setProfileInfoDirty(true);
        setHasUnsavedChanges(true);
    };

    // Persist profile name/title/links to Firestore (used by Apply All)
    const handleSaveProfileInfo = async (silent = false): Promise<SaveOutcome> => {
        try {
            const linksMap = socialLinks.reduce((acc, link) => {
                acc[link.name] = link.url;
                return acc;
            }, {} as Record<string, string>);

            await setDoc(doc(db, 'Settings', 'Account'), {
                name: profileName,
                title: profileTitle,
                Email: contactEmail.trim(),
                'Social Links': linksMap
            // mergeFields replaces each field whole; a plain merge deep-merges the links
            // map, so a removed link would never leave Firestore.
            }, { mergeFields: ['name', 'title', 'Email', 'Social Links'] });

            if (!silent) safeSetAlert({ show: true, type: 'success', message: 'Profile updated!', duration: 3000 });
            return 'saved';
        } catch (err) {
            console.error('Error saving profile info', err);
            if (!silent) safeSetAlert({ show: true, type: 'error', message: 'Failed to update profile.' });
            return 'failed';
        }
    };

    const handleSaveProfileImage = async (silent = false): Promise<SaveOutcome> => {
        // The preview always holds the stored image, so only a staged change is saved.
        if (!profileImageDirty && !profileImageFile) return 'skipped';
        if (!profileImageFile && !profileImagePreview) return 'skipped';

        try {
            setProfileImageUploading(true);
            setIsLoading(true);

            if (profileImageFile) {
                const storageRef = ref(storage, `src/imgs/Settings/Profile_${Date.now()}_cropped.webp`);
                await uploadBytes(storageRef, profileImageFile);
                const downloadURL = await getDownloadURL(storageRef);

                await setDoc(doc(db, 'Settings', 'Account'), { imageUrl: downloadURL }, { merge: true });
            } else if (profileImagePreview && profileImagePreview.startsWith('http')) {
                // Selected from Firebase / remote URL - just persist the URL
                await setDoc(doc(db, 'Settings', 'Account'), { imageUrl: profileImagePreview }, { merge: true });
            } else {
                // Local data URL without a file - nothing to upload to storage
                return 'skipped';
            }

            if (!silent) safeSetAlert({ show: true, type: 'success', message: 'Profile image updated!', duration: 3000 });

            // clear temporary states (whether anything else is still unsaved is Apply's call)
            setProfileImageDirty(false);
            setProfileImageBackupPreview(null);
            setProfileImageBackupFile(null);
            setProfileImageFile(null);
            return 'saved';
        } catch (error) {
            console.error("Error updating profile image:", error);
            if (!silent) safeSetAlert({ show: true, type: 'error', message: 'Failed to update profile image.' });
            return 'failed';
        } finally {
            setProfileImageUploading(false);
            setIsLoading(false);
        }
    };

    // Tabs definition
    const tabs = [
        { id: 'availability', label: 'Availability', icon: Sliders },
        { id: 'stack', label: 'Tech Stack', icon: Code },
        { id: 'account', label: 'Account', icon: User },
        { id: 'calendar', label: 'Calendar', icon: CalendarDays },
        { id: 'mcp', label: 'MCP', icon: Plug },
    ] as const;

    return {
        ...s,
        handleApplyAll,
        handleCancelAll,
        getAvailabilityColor,
        handleSaveStack,
        handleDeleteStack,
        closeStackModal,
        handleHeroImageUpload,
        handleHeroImageUploadDark,
        handleClearHeroImageDark,
        handleProfileImageUpload,
        onCropComplete,
        handleCropSave,
        handleSkipCrop,
        handleCropCancel,
        handleCancelProfileImageChange,
        addSocialLink,
        tabs,
    };
}

export type SettingsState = ReturnType<typeof useSettingsActions>;
