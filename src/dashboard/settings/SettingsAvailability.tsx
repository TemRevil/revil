import { Clock } from 'lucide-react';
import { motion } from 'motion/react';
import Select from '../../ui/Select';
import type { SettingsState } from './useSettingsActions';

export default function SettingsAvailability({ s }: { s: SettingsState }) {
    const {
        availability,
        setAvailability,
        selectedZone,
        setSelectedZone,
        currentTime,
        isDark,
        setHasUnsavedChanges,
        zonePickerOptions,
        getAvailabilityColor,
    } = s;
    return (
                        <motion.div
                            key="availability"
                            initial={{ opacity: 0, y: 6 }}
                            animate={{ opacity: 1, y: 0 }}
                            exit={{ opacity: 0, y: -6 }}
                            transition={{ duration: 0.15, ease: 'easeInOut' }}
                            className="settings-section flex flex-col gap-6"
                        >
                            {/* Availability Settings */}
                            <div className="settings-panel glass-panel p-6 flex flex-col gap-6 relative z-10">
                            <h3 className="heading-md text-base sm:text-lg md:text-xl">Availability Settings</h3>
                            <div className="flex flex-col gap-6">
                                {/* Current Availability Slider */}
                                <div>
                                    <div className="flex-row-between">
                                        <label className="text-sec text-sm">Current Availability</label>
                                        <span className="font-bold text-sm" style={{ color: getAvailabilityColor(availability) }}>{availability}%</span>
                                    </div>
                                    <div className="h-2 bg-gray-500/10 overflow-hidden relative">
                                        <div className="absolute left-0 top-0 h-full" style={{ width: `${availability}%`, background: 'linear-gradient(to right, rgb(239, 68, 68), rgb(234, 179, 8), rgb(34, 197, 94))' }} />
                                    </div>
                                    <input
                                        type="range"
                                        min="0"
                                        max="100"
                                        value={availability}
                                        onChange={(e) => { setAvailability(Number(e.target.value)); setHasUnsavedChanges(true); }}
                                        className="w-full cursor-pointer"
                                        style={{ accentColor: getAvailabilityColor(availability) }}
                                    />
                                    <div className="flex justify-between text-xs sm:text-sm">
                                        <span className="text-red-500">Not Available</span>
                                        <span className="text-green-500">Available</span>
                                    </div>
                                </div>

                                {/* Current Time / Timezone */}
                                <div>
                                    <div className="flex-row-between stack-on-small">
                                        <label className="text-sec text-sm sm:text-base md:text-lg flex items-center gap-2">
                                            <Clock size={16} />
                                            Current Time
                                        </label>
                                        <div className="text-right">
                                            <span className="text-lg sm:text-xl md:text-2xl font-bold text-blue-500 font-mono">{currentTime}</span>
                                        </div>
                                    </div>
                                    <div className="flex flex-col sm:flex-row gap-3">
                                        {/* Timezone (reusable blurry Select) */}
                                        <div className="flex-1 min-w-[140px]">
                                            <Select
                                                value={selectedZone}
                                                options={zonePickerOptions}
                                                onChange={(v) => { setSelectedZone(v); setHasUnsavedChanges(true); }}
                                                isDark={isDark}
                                                searchable
                                                aria-label="Timezone"
                                            />
                                        </div>
                                    </div>
                                </div>
                            </div>
                        </div>

                    </motion.div>
    );
}
