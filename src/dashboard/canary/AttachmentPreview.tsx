import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { ExternalLink, X } from 'lucide-react';
import type { CanaryView } from './canaryOptions';

export default function AttachmentPreview({ s }: { s: CanaryView }) {
    const {
        previewAttachment,
        setPreviewAttachment,
    } = s;
    return (
                typeof document !== 'undefined' && createPortal(
                    <AnimatePresence>
                        {previewAttachment && (
                            <motion.div
                                initial={{ opacity: 0 }}
                                animate={{ opacity: 1 }}
                                exit={{ opacity: 0 }}
                                onClick={() => setPreviewAttachment(null)}
                                className="fixed inset-0 z-[2000] flex items-center justify-center bg-black/80 backdrop-blur-md p-4 sm:p-8"
                            >
                                <div
                                    className="relative max-w-5xl max-h-full w-full rounded-2xl overflow-hidden shadow-2xl bg-black"
                                    onClick={(e) => e.stopPropagation()}
                                >
                                    <button
                                        onClick={() => setPreviewAttachment(null)}
                                        className="absolute top-4 right-4 z-50 p-2 rounded-full bg-black/50 hover:bg-black/80 text-white backdrop-blur-md transition-colors"
                                    >
                                        <X size={24} />
                                    </button>

                                    <div className="flex w-full h-full items-center justify-center bg-zinc-900">
                                        {/\.(jpg|jpeg|png|gif|webp)$/i.test(previewAttachment.name) ? (
                                            <img
                                                src={previewAttachment.url}
                                                alt={previewAttachment.name}
                                                className="max-w-full max-h-[85vh] object-contain"
                                            />
                                        ) : /\.(mp4|webm|ogg)$/i.test(previewAttachment.name) ? (
                                            <video
                                                controls
                                                autoPlay
                                                src={previewAttachment.url}
                                                className="max-w-full max-h-[85vh]"
                                            />
                                        ) : (
                                            <iframe
                                                src={previewAttachment.url}
                                                title={previewAttachment.name}
                                                className="w-full h-[85vh] bg-white"
                                            />
                                        )}
                                    </div>

                                    <div className="absolute bottom-0 left-0 right-0 p-4 bg-gradient-to-t from-black/80 to-transparent text-white">
                                        <div className="flex items-center justify-between">
                                            <span className="font-bold truncate">{previewAttachment.name}</span>
                                            <a
                                                href={previewAttachment.url}
                                                target="_blank"
                                                rel="noreferrer"
                                                className="px-4 py-2 rounded-lg bg-white/10 hover:bg-white/20 transition-colors flex items-center gap-2 text-sm font-bold"
                                            >
                                                <ExternalLink size={14} /> Open Original
                                            </a>
                                        </div>
                                    </div>
                                </div>
                            </motion.div>
                        )}
                    </AnimatePresence>,
                    document.body
                )
    );
}
