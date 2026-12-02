import { Edit2, HardDrive, Link, Mail, Moon, Plus, Save, Sun, Trash2, Upload, User, X } from 'lucide-react';
import { motion } from 'motion/react';
import { isValidContactEmail } from './useSettingsState';
import type { SettingsState } from './useSettingsActions';

export default function SettingsAccount({ s }: { s: SettingsState }) {
    const {
        setFirebaseBrowserOpen,
        setFirebaseSelectTarget,
        heroImagePreview,
        heroImageInputRef,
        heroImagePreviewDark,
        heroImageInputRefDark,
        heroImageMode,
        setHeroImageMode,
        profileImagePreview,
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
        profileImageDirty,
        setProfileInfoDirty,
        profileImageUploading,
        heroImageResolution,
        heroImageSize,
        heroImageSizeLoading,
        heroImageResolutionDark,
        heroImageSizeDark,
        heroImageSizeLoadingDark,
        safeSetAlert,
        setHasUnsavedChanges,
        handleHeroImageUpload,
        handleHeroImageUploadDark,
        handleClearHeroImageDark,
        handleProfileImageUpload,
        handleCancelProfileImageChange,
        addSocialLink,
    } = s;
    return (
                        <motion.div
                            key="account"
                            initial={{ opacity: 0, y: 6 }}
                            animate={{ opacity: 1, y: 0 }}
                            exit={{ opacity: 0, y: -6 }}
                            transition={{ duration: 0.15, ease: 'easeInOut' }}
                            className="settings-section grid grid-cols-1 md:grid-cols-12 gap-6 items-start"
                        >
                            <div className="settings-panel md:col-span-4 glass-panel p-6 flex flex-col gap-5">
                            <div className="flex items-center justify-between gap-3">
                                <h3 className="heading-md text-base sm:text-lg md:text-xl flex items-center mb-0">
                                    <User size={22} className="mr-3" />
                                    Hero Section Images
                                </h3>
                                {heroImageMode === 'dark' && heroImagePreviewDark && (
                                    <button
                                        onClick={handleClearHeroImageDark}
                                        className="text-[10px] uppercase tracking-wider text-red-400/70 hover:text-red-400 transition shrink-0"
                                        title="Clear dark hero image"
                                    >
                                        Clear
                                    </button>
                                )}
                            </div>

                            {/* Light / Dark toggle - one uploader, switch which image you're editing */}
                            <div
                                role="tablist"
                                aria-label="Hero image mode"
                                className="grid grid-cols-2 gap-1 p-1 rounded-xl"
                                style={{ background: 'rgba(128,128,128,0.06)', border: '1px solid var(--section-border)' }}
                            >
                                {(['light', 'dark'] as const).map((mode) => {
                                    const active = heroImageMode === mode;
                                    const isLight = mode === 'light';
                                    const missing = !isLight && !heroImagePreviewDark;
                                    return (
                                        <button
                                            key={mode}
                                            role="tab"
                                            aria-selected={active}
                                            onClick={() => setHeroImageMode(mode)}
                                            className="flex items-center justify-center gap-2 py-2 rounded-lg text-sm font-semibold transition-colors cursor-pointer"
                                            style={active
                                                ? { background: 'var(--accent)', color: '#fff', boxShadow: '0 1px 4px rgba(0,0,0,0.12)' }
                                                : { background: 'transparent', color: 'var(--text-muted)' }}
                                        >
                                            {isLight ? <Sun size={15} /> : <Moon size={15} />}
                                            {isLight ? 'Light' : 'Dark'}
                                            {missing && (
                                                <span
                                                    className="w-1.5 h-1.5 rounded-full"
                                                    style={{ background: 'currentColor', opacity: 0.45 }}
                                                    title="No dark image set"
                                                />
                                            )}
                                        </button>
                                    );
                                })}
                            </div>

                            {/* Active uploader, bound to the selected mode */}
                            {(() => {
                                const isLight = heroImageMode === 'light';
                                const preview = isLight ? heroImagePreview : heroImagePreviewDark;
                                const resolution = isLight ? heroImageResolution : heroImageResolutionDark;
                                const fileSize = isLight ? heroImageSize : heroImageSizeDark;
                                const sizeLoading = isLight ? heroImageSizeLoading : heroImageSizeLoadingDark;
                                const onUpload = () => (isLight ? heroImageInputRef : heroImageInputRefDark).current?.click();
                                const onBrowse = () => { setFirebaseSelectTarget(isLight ? 'hero' : 'heroDark'); setFirebaseBrowserOpen(true); };
                                return (
                                    <div className="flex flex-col gap-2">
                                        <div className="group relative overflow-hidden w-full max-w-full mx-auto md:mx-0 rounded-md bg-[var(--input-bg)] flex items-center justify-center border border-[var(--section-border)]" style={{ paddingTop: '133%' }}>
                                            {preview ? (
                                                <img src={preview} alt={isLight ? 'Hero Light Preview' : 'Hero Dark Preview'} className="absolute inset-0 w-full h-full object-cover rounded-md" />
                                            ) : (
                                                <div className="absolute inset-0 flex flex-col items-center justify-center text-muted gap-2">
                                                    {isLight ? <User size={48} className="opacity-20" /> : <Moon size={40} className="opacity-20" />}
                                                    <span className="text-xs font-semibold uppercase tracking-widest opacity-30">{isLight ? 'No Image' : 'No Dark Image'}</span>
                                                    {!isLight && <span className="text-[10px] text-muted opacity-70 px-4 text-center">Falls back to light image if empty</span>}
                                                </div>
                                            )}

                                            <div className="absolute inset-0 bg-white/10 backdrop-blur-sm flex items-center justify-center gap-3 opacity-0 group-hover:opacity-100 transition-opacity rounded-md">
                                                <button
                                                    onClick={onUpload}
                                                    aria-label={isLight ? 'Upload light hero image' : 'Upload dark hero image'}
                                                    className="inline-flex items-center gap-3 px-4 py-2 rounded-md bg-blue-500/10 border border-blue-500/20 text-blue-400 font-semibold hover:bg-blue-500/20 transition"
                                                >
                                                    <span className="p-1.5 rounded-full bg-blue-500/10 flex items-center justify-center border border-blue-500/10">
                                                        <Upload size={16} className="text-blue-400" />
                                                    </span>
                                                    <span className="hidden sm:inline text-blue-400 tracking-wide font-semibold">Upload</span>
                                                </button>

                                                <button
                                                    onClick={onBrowse}
                                                    className="inline-flex items-center gap-2 px-4 py-2 rounded-md bg-orange-400/10 border border-orange-400/20 text-orange-400 font-semibold hover:bg-orange-400/20 transition"
                                                >
                                                    <HardDrive size={16} className="text-orange-400" />
                                                    <span className="text-orange-400">Browse</span>
                                                </button>
                                            </div>
                                        </div>
                                        {resolution ? (
                                            <p className="text-muted text-xs">
                                                Resolution: <span className="font-mono text-xs">{resolution}</span>
                                                {fileSize && <span className="text-muted"> &nbsp;•&nbsp; <span className="font-mono text-xs">{fileSize}</span></span>}
                                                {sizeLoading && <span className="text-muted"> &nbsp;•&nbsp; <span className="text-xs">checking...</span></span>}
                                            </p>
                                        ) : (
                                            <p className="text-muted text-xs">{isLight ? 'JPG, PNG or WebP. Max 2MB' : 'Optional · shown only in dark mode'}</p>
                                        )}
                                    </div>
                                );
                            })()}

                            {/* Hidden file inputs kept always-mounted so the refs never detach */}
                            <input ref={heroImageInputRef} type="file" accept="image/*" onChange={handleHeroImageUpload} style={{ display: 'none' }} />
                            <input ref={heroImageInputRefDark} type="file" accept="image/*" onChange={handleHeroImageUploadDark} style={{ display: 'none' }} />
                        </div>

                        <div className="md:col-span-8 flex flex-col gap-6">
                            {/* Profile */}
                            <div className="settings-panel glass-panel p-6 flex flex-col gap-4">
                                <h3 className="heading-md text-base sm:text-lg md:text-xl flex items-center mb-2">
                                    <User size={22} className="mr-3" />
                                    Profile
                                </h3>
                                <div className="flex flex-col md:flex-row items-center gap-6">
                                    <div className="group relative flex-shrink-0">
                                        <div className="w-28 h-28 sm:w-32 sm:h-32 md:w-36 md:h-36 rounded-full overflow-hidden border-2 border-blue-400 p-0.5 flex-shrink-0 mx-auto sm:mx-0 bg-[var(--input-bg)] flex items-center justify-center">
                                            {profileImagePreview ? (
                                                <img src={profileImagePreview} alt="Profile Preview" className="w-full h-full object-cover rounded-full" />
                                            ) : (
                                                <User size={40} className="text-muted opacity-40" />
                                            )}
                                        </div>

                                        <div className="absolute inset-0 flex items-center justify-center gap-3 opacity-0 group-hover:opacity-100 transition-opacity bg-white/10 backdrop-blur-sm rounded-full">
                                            <button
                                                aria-label="Upload profile image"
                                                onClick={() => profileImageInputRef.current?.click()}
                                                className="w-10 h-10 rounded-full bg-blue-500/10 border border-blue-500/20 text-blue-400 flex items-center justify-center hover:bg-blue-500/20 transition"
                                            >
                                                <Upload size={16} />
                                            </button>

                                            <button
                                                aria-label="Browse profile image"
                                                onClick={() => { setFirebaseSelectTarget('profile'); setFirebaseBrowserOpen(true); }}
                                                className="w-10 h-10 rounded-full bg-orange-400/10 border border-orange-400/20 text-orange-400 flex items-center justify-center hover:bg-orange-400/20 transition"
                                            >
                                                <HardDrive size={16} />
                                            </button>
                                        </div>
                                    </div>

                                    <div className="w-full flex-1">
                                        <div className="flex flex-col sm:flex-row gap-3 w-full">
                                            <div className="sm:text-left flex-1">
                                                {!isEditingProfile ? (
                                                    <>
                                                        <div className="font-bold">{profileName}</div>
                                                        <div className="text-sec text-sm opacity-70">{profileTitle}</div>
                                                        {profileImageResolution ? (
                                                            <p className="text-muted text-xs mt-1">
                                                                Resolution: <span className="font-mono text-xs">{profileImageResolution}</span>
                                                                {profileImageSize && <span className="text-muted"> &nbsp;•&nbsp; <span className="font-mono text-xs">{profileImageSize}</span></span>}
                                                                {profileImageSizeLoading && <span className="text-muted"> &nbsp;•&nbsp; <span className="text-xs">checking...</span></span>}
                                                            </p>
                                                        ) : null}
                                                        <p className="text-muted text-xs mt-2">Profile image is used across the site</p>
                                                    </>
                                                ) : (
                                                    <div className="flex flex-col gap-2">
                                                        <input className="input-field" value={profileName} onChange={(e) => { setProfileName(e.target.value); setHasUnsavedChanges(true); }} placeholder="Full name" />
                                                        <input className="input-field" value={profileTitle} onChange={(e) => { setProfileTitle(e.target.value); setHasUnsavedChanges(true); }} placeholder="Job title" />
                                                    </div>
                                                )}

                                            </div>

                                            <div className="flex items-center gap-2 self-start sm:self-auto">
                                                {!isEditingProfile ? (
                                                    <button onClick={() => { setProfileBackup({ name: profileName, title: profileTitle }); setIsEditingProfile(true); }} className="btn btn-secondary px-3 py-2">
                                                        <Edit2 size={16} />
                                                        <span className="hidden sm:inline ml-2">Edit</span>
                                                    </button>
                                                ) : (
                                                    <>
                                                        <button onClick={() => {
                                                            // Stage changes locally; Apply Changes will persist to Firebase
                                                            setHasUnsavedChanges(true);
                                                            setProfileInfoDirty(true);
                                                            setIsEditingProfile(false);
                                                            setProfileBackup(null);
                                                            safeSetAlert({ show: true, type: 'success', message: 'Profile changes staged. Click Apply Changes at the bottom of the page to save permanently.', duration: 3000 });
                                                        }} className="btn btn-primary px-3 py-2"><Save size={16} /><span className="hidden sm:inline ml-2">Save</span>
                                                        </button>
                                                        <button onClick={() => {
                                                            if (profileBackup) {
                                                                setProfileName(profileBackup.name);
                                                                setProfileTitle(profileBackup.title);
                                                                setProfileBackup(null);
                                                            }
                                                            setIsEditingProfile(false);
                                                        }} className="btn btn-secondary px-3 py-2"><X size={16} /><span className="hidden sm:inline ml-2">Cancel</span></button>
                                                    </>
                                                )}
                                            </div>
                                        </div>

                                        <div className="mt-3 flex items-center justify-between">
                                            <div className="flex gap-2 items-center">
                                                {profileImageDirty ? (
                                                    <>
                                                        <button onClick={() => {
                                                            // Stage upload - actual upload will happen when Apply Changes is clicked
                                                            setHasUnsavedChanges(true);
                                                            safeSetAlert({ show: true, type: 'success', message: 'Profile image staged. Click Apply Changes to save to Firebase.', duration: 3000 });
                                                        }} className="btn btn-primary px-3 py-2" disabled={profileImageUploading}>{profileImageUploading ? 'Saving...' : (<><Save size={16} /><span className="hidden sm:inline ml-2">Save Image</span></>)}</button>
                                                        <button onClick={handleCancelProfileImageChange} className="btn btn-secondary px-3 py-2"><X size={16} /><span className="hidden sm:inline ml-2">Cancel</span></button>
                                                    </>
                                                ) : null}
                                            </div>

                                            <input ref={profileImageInputRef} type="file" accept="image/*" onChange={handleProfileImageUpload} style={{ display: 'none' }} />
                                        </div>
                                    </div>
                                </div>
                            </div>

                            {/* Social Links Editor */}
                            <div className="settings-panel glass-panel p-6 flex flex-col gap-5">
                                <h3 className="heading-md text-base sm:text-lg md:text-xl flex items-center m-0">
                                    <Link size={22} className="mr-3" />
                                    Social Links
                                </h3>

                                {/* Email */}
                                <div className="flex flex-col gap-1.5">
                                    <label htmlFor="settings-contact-email" className="text-xs font-semibold text-muted">Email</label>
                                    <div className="relative">
                                        <Mail size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-muted pointer-events-none" />
                                        <input
                                            id="settings-contact-email"
                                            type="email"
                                            autoComplete="email"
                                            className="input-field w-full !h-11 !py-0 !pl-10 !text-sm"
                                            style={contactEmail.trim() && !isValidContactEmail(contactEmail) ? { borderColor: '#ef4444' } : undefined}
                                            placeholder="hello@example.com"
                                            value={contactEmail}
                                            onChange={(e) => { setContactEmail(e.target.value); setProfileInfoDirty(true); setHasUnsavedChanges(true); }}
                                        />
                                    </div>
                                    <span className="text-xs text-muted">Shown first on the book page and on the CV. Leave empty to hide it.</span>
                                </div>

                                {/* Links */}
                                <div className="flex flex-col gap-2">
                                    <div className="flex items-center justify-between">
                                        <span className="text-xs font-semibold text-muted">Links</span>
                                        <span className="text-xs text-muted tabular-nums">{socialLinks.length}/5</span>
                                    </div>
                                    {socialLinks.length > 0 ? (
                                        <ul className="flex flex-col gap-1.5 m-0 p-0 list-none">
                                            {socialLinks.map((link, index) => (
                                                <li key={index} className="flex items-center gap-3 h-12 pl-3 pr-1.5 rounded-xl bg-black/[0.03] dark:bg-white/[0.04]">
                                                    <span className="w-7 h-7 rounded-lg bg-blue-500/10 text-blue-500 grid place-items-center shrink-0">
                                                        <Link size={14} />
                                                    </span>
                                                    <span className="font-bold text-sm truncate shrink-0 max-w-[40%]">{link.name}</span>
                                                    <span className="text-xs text-muted truncate min-w-0 flex-1">{link.url}</span>
                                                    <button
                                                        type="button"
                                                        aria-label={`Remove ${link.name}`}
                                                        className="w-9 h-9 grid place-items-center shrink-0 text-red-400 hover:bg-red-500/10 rounded-lg transition-colors"
                                                        onClick={() => {
                                                            const newLinks = [...socialLinks];
                                                            newLinks.splice(index, 1);
                                                            setSocialLinks(newLinks);
                                                            setProfileInfoDirty(true);
                                                            setHasUnsavedChanges(true);
                                                        }}
                                                    >
                                                        <Trash2 size={15} />
                                                    </button>
                                                </li>
                                            ))}
                                        </ul>
                                    ) : (
                                        <div className="text-center p-5 border border-dashed border-black/10 dark:border-white/10 rounded-xl text-muted text-sm">
                                            No links yet. Add up to 5.
                                        </div>
                                    )}
                                </div>

                                {/* Add a link */}
                                {socialLinks.length < 5 && (
                                    <div className="grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)_auto] gap-2 items-end">
                                        <div className="flex flex-col gap-1.5">
                                            <label htmlFor="settings-link-name" className="text-xs font-semibold text-muted">Name</label>
                                            <input
                                                id="settings-link-name"
                                                className="input-field w-full !h-11 !py-0 !text-sm"
                                                placeholder="GitHub"
                                                value={newLinkName}
                                                onChange={(e) => setNewLinkName(e.target.value)}
                                            />
                                        </div>
                                        <div className="flex flex-col gap-1.5">
                                            <label htmlFor="settings-link-url" className="text-xs font-semibold text-muted">Address</label>
                                            <input
                                                id="settings-link-url"
                                                className="input-field w-full !h-11 !py-0 !text-sm"
                                                placeholder="https://..."
                                                value={newLinkUrl}
                                                onChange={(e) => setNewLinkUrl(e.target.value)}
                                                onKeyDown={(e) => { if (e.key === 'Enter') addSocialLink(); }}
                                            />
                                        </div>
                                        <button
                                            type="button"
                                            className="btn btn-primary h-11 !py-0 px-5 justify-center"
                                            disabled={!newLinkName.trim() || !newLinkUrl.trim()}
                                            onClick={addSocialLink}
                                        >
                                            <Plus size={18} /> Add
                                        </button>
                                    </div>
                                )}
                            </div>
                        </div>
                    </motion.div>
    );
}
