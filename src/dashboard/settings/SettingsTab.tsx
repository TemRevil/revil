import { createPortal } from 'react-dom';
import { X, ZoomIn } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import Cropper from 'react-easy-crop';
import MFirebaseStorage from '../StoragePicker';
import Alert from '../../ui/Alert';
import MStackItem from './StackItemForm';
import DMcpPanel from './McpSettings';
import DCalendarPanel from './CalendarSettings';
import SaveBar from '../SaveBar';
import LoadingCurtain from '../../ui/LoadingCurtain';
import MConfirmModal from '../ConfirmModal';
import SettingsAvailability from './SettingsAvailability';
import SettingsStack from './SettingsStack';
import SettingsAccount from './SettingsAccount';
import { useSettingsState } from './useSettingsState';
import { useSettingsActions } from './useSettingsActions';

export default function DSettings() {
    const state = useSettingsActions(useSettingsState());
    const {
        crop,
        setCrop,
        zoom,
        setZoom,
        isCropping,
        originalImageSrc,
        isDark,
        onCropComplete,
        handleCropSave,
        handleSkipCrop,
        handleCropCancel,
    } = state;
    if (isCropping && originalImageSrc) {
        return createPortal(
            <div className="fixed inset-0 bg-black/60 backdrop-blur-md z-[3000] flex items-center justify-center p-4 animate-fade-in">
                <div className="w-full max-w-lg">
                    <div className={`glass-panel overflow-hidden rounded-2xl border ${isDark ? 'border-white/10 bg-zinc-900/90' : 'border-black/5 bg-white/90'}`}>
                        {/* Header */}
                        <div className="flex items-center justify-between p-5 border-b border-white/5">
                            <div className="flex items-center gap-3">
                                <div className="p-2 rounded-lg bg-blue-500/10 text-blue-500">
                                    <ZoomIn size={20} />
                                </div>
                                <div>
                                    <h3 className="font-bold text-base leading-none">Crop Photo</h3>
                                    <p className="text-[11px] text-muted mt-1 uppercase tracking-wider font-medium opacity-60">Adjust your profile image</p>
                                </div>
                            </div>
                            <button 
                                onClick={handleCropCancel}
                                className="p-2 rounded-full hover:bg-white/5 text-muted transition-colors"
                            >
                                <X size={20} />
                            </button>
                        </div>

                        {/* Cropper Area */}
                        <div className="relative h-[400px] w-full bg-black/20">
                            <Cropper
                                image={originalImageSrc}
                                crop={crop}
                                zoom={zoom}
                                aspect={1}
                                cropShape="round"
                                showGrid={false}
                                onCropChange={setCrop}
                                onCropComplete={onCropComplete}
                                onZoomChange={setZoom}
                                style={{
                                    containerStyle: { background: 'transparent' },
                                    cropAreaStyle: {
                                        border: '2px solid white',
                                        boxShadow: '0 0 0 9999px rgba(0, 0, 0, 0.5)'
                                    }
                                }}
                            />
                        </div>

                        {/* Controls */}
                        <div className="p-6 flex flex-col gap-6">
                            <div className="flex items-center gap-4">
                                <span className="text-xs font-semibold text-muted w-10">Zoom</span>
                                <input
                                    type="range"
                                    value={zoom}
                                    min={1}
                                    max={3}
                                    step={0.01}
                                    onChange={(e) => setZoom(Number(e.target.value))}
                                    className="flex-1 h-1.5 bg-gray-500/20 rounded-lg appearance-none cursor-pointer accent-blue-500"
                                />
                                <span className="text-xs font-mono text-blue-500 w-10 text-right font-bold">
                                    {Math.round(zoom * 100)}%
                                </span>
                            </div>

                            <div className="flex flex-wrap items-center justify-between gap-4">
                                <div className="text-[11px] text-muted max-w-[200px]">
                                    <span className="opacity-60">Drag to move. Scroll or use slider to zoom.</span>
                                </div>
                                
                                <div className="flex items-center gap-2">
                                    <button
                                        type="button"
                                        onClick={handleCropCancel}
                                        className="btn btn-secondary text-xs px-4 py-2"
                                    >
                                        Cancel
                                    </button>
                                    
                                    {originalImageSrc.startsWith('http') && (
                                        <button
                                            type="button"
                                            onClick={handleSkipCrop}
                                            className="btn btn-secondary text-xs px-4 py-2 bg-blue-500/5 border-blue-500/10 text-blue-500 hover:bg-blue-500/10"
                                        >
                                            Skip
                                        </button>
                                    )}

                                    <button
                                        type="button"
                                        onClick={handleCropSave}
                                        className="btn btn-primary text-xs px-6 py-2 shadow-lg shadow-blue-500/20"
                                    >
                                        Save Changes
                                    </button>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            </div>,
            document.body
        );
    }

    const s = state;
    const {
        isLoading,
        activeTab,
        stackModalOpen,
        editingStack,
        firebaseBrowserOpen,
        setFirebaseBrowserOpen,
        firebaseSelectTarget,
        setFirebaseSelectTarget,
        confirmConfig,
        setConfirmConfig,
        setHeroImagePreview,
        setHeroImageFile,
        setHeroImageDirty,
        setHeroImagePreviewDark,
        setHeroImageFileDark,
        setHeroImageDirtyDark,
        profileImagePreview,
        profileImageFile,
        profileImageBackupPreview,
        setProfileImageBackupPreview,
        setProfileImageBackupFile,
        handleTabChange,
        setIsCropping,
        setOriginalImageSrc,
        alert,
        safeSetAlert,
        hasUnsavedChanges,
        setHasUnsavedChanges,
        handleApplyAll,
        handleCancelAll,
        handleSaveStack,
        closeStackModal,
        tabs,
    } = s;
    return (
        <div className="h-[85vh] flex flex-col gap-6 relative">
            <LoadingCurtain open={isLoading} portal />
            {/* Custom Alert */}
            {alert.show && (
                <Alert
                    type={alert.type}
                    message={alert.message}
                    onClose={() => safeSetAlert({ show: false, type: alert.type, message: alert.message })}
                />
            )}

            {/* Tabs */}
            <div className="glass-surface p-1.5 rounded-xl flex gap-2 overflow-x-auto shrink-0">
                {tabs.map(tab => {
                    const Icon = tab.icon;
                    const isActive = activeTab === tab.id;
                    return (
                        <button
                            key={tab.id}
                            onClick={() => handleTabChange(tab.id)}
                            className={`
                                settings-tab-btn flex items-center gap-2 px-5 py-3 rounded-lg border-none cursor-pointer font-sans font-semibold text-sm whitespace-nowrap transition-all
                                ${isActive ? 'tab-active bg-blue-500/15 text-blue-500' : 'bg-transparent text-gray-500 hover:bg-blue-500/10 hover:text-blue-500 dark:text-gray-400 dark:hover:text-blue-400'}
                            `}
                        >
                            <Icon size={18} />
                            <span className="hidden sm:inline">{tab.label}</span>
                        </button>
                    );
                })}
            </div>

            {/* Content Container with overflow-x-hidden for clean transitions */}
            <div className="flex-1 overflow-y-auto overflow-x-hidden flex flex-col gap-6 p-4 custom-scrollbar">
                {/* initial={false}: the dashboard fades the whole tab in once, so the first
                    section is already in place; a section only enters on a switch. */}
                <AnimatePresence mode="wait" initial={false}>
                    {activeTab === 'availability' && <SettingsAvailability key="availability" s={s} />}

                    {activeTab === 'stack' && <SettingsStack key="stack" s={s} />}

                    {activeTab === 'account' && <SettingsAccount key="account" s={s} />}

                    {activeTab === 'calendar' && (
                        <motion.div
                            key="calendar"
                            initial={{ opacity: 0, y: 6 }}
                            animate={{ opacity: 1, y: 0 }}
                            exit={{ opacity: 0, y: -6 }}
                            transition={{ duration: 0.15, ease: 'easeInOut' }}
                            className="settings-section"
                        >
                            <DCalendarPanel isDark={isDark} />
                        </motion.div>
                    )}

                    {activeTab === 'mcp' && (
                        <motion.div
                            key="mcp"
                            initial={{ opacity: 0, y: 6 }}
                            animate={{ opacity: 1, y: 0 }}
                            exit={{ opacity: 0, y: -6 }}
                            transition={{ duration: 0.15, ease: 'easeInOut' }}
                            className="settings-section"
                        >
                            <DMcpPanel isDark={isDark} />
                        </motion.div>
                    )}
                </AnimatePresence>
            </div>

            {/* Stack Modal */}
            <MStackItem
                isOpen={stackModalOpen}
                onClose={closeStackModal}
                onSave={handleSaveStack}
                initialData={editingStack}
            />

            {/* Sticky Action Bar (shared component) */}
            <SaveBar show={hasUnsavedChanges} onApply={handleApplyAll} onCancel={handleCancelAll} isDark={isDark} />

            {/* Firebase Browser */}
            <MFirebaseStorage
                isOpen={firebaseBrowserOpen}
                onClose={() => { setFirebaseBrowserOpen(false); setFirebaseSelectTarget(null); }}
                onSelect={(url) => {
                    if (firebaseSelectTarget === 'hero') {
                        setHeroImagePreview(url);
                        setHeroImageFile(null);
                        setHeroImageDirty(true);
                        setHasUnsavedChanges(true);
                    } else if (firebaseSelectTarget === 'heroDark') {
                        setHeroImagePreviewDark(url);
                        setHeroImageFileDark(null);
                        setHeroImageDirtyDark(true);
                        setHasUnsavedChanges(true);
                    } else if (firebaseSelectTarget === 'profile') {
                        // Backup current profile if not already backed up
                        if (!profileImageBackupPreview) {
                            setProfileImageBackupPreview(profileImagePreview);
                            setProfileImageBackupFile(profileImageFile);
                        }
                        setOriginalImageSrc(url);
                        setIsCropping(true);
                    }
                    setFirebaseSelectTarget(null);
                    setFirebaseBrowserOpen(false);
                }}
                fileTypes={['svg', 'png', 'jpg', 'jpeg', 'webp']}
                title={
                    firebaseSelectTarget === 'hero' ? 'Select Light Hero Image' :
                    firebaseSelectTarget === 'heroDark' ? 'Select Dark Hero Image' :
                    firebaseSelectTarget === 'profile' ? 'Select Profile Image' :
                    'Select File'
                }
            />

            <MConfirmModal
                isOpen={confirmConfig.isOpen}
                title={confirmConfig.title}
                message={confirmConfig.message}
                type={confirmConfig.type}
                onConfirm={confirmConfig.onConfirm}
                onClose={() => setConfirmConfig(prev => ({ ...prev, isOpen: false }))}
                confirmText="Confirm"
            />

        </div >
    );
};

