import { ArrowRight, BellOff, BellRing, Briefcase, Check, Copy, Eye, FileText, Footprints, MoreVertical } from 'lucide-react';
import Reflow from '../../ui/Reflow';
import type { TrailsState } from './useTrails';

export default function TrailsLinks({ s }: { s: TrailsState }) {
    const {
        windowWidth,
        isDark,
        setView,
        links,
        setStoryFilter,
        setLinkFilter,
        name,
        setName,
        forField,
        setForField,
        copied,
        createLink,
        patchLink,
        copyToClipboard,
        openMenu,
    } = s;
    return (
                            <div className="flex flex-col h-full min-h-0">
                                <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar pr-1 pb-12">
                                    <div className="grid gap-6 items-start" style={{
                                        gridTemplateColumns: windowWidth >= 1100 ? 'minmax(0, 320px) minmax(0, 1fr)' : 'minmax(0, 1fr)',
                                    }}>
                                        {/* Pinned once there are two columns: you can keep making links
                                            without scrolling back up past everything you already made. */}
                                        <div className="glass-panel p-6 sm:p-7"
                                            style={windowWidth >= 1100 ? { position: 'sticky', top: 0 } : undefined}>
                                            <h3 className="heading-sm mb-5">New link</h3>
                                            <div className="flex flex-col gap-4">
                                                <div className="flex flex-col gap-2">
                                                    <label className="text-[10px] font-bold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }} htmlFor="trails-link-name">Who it is for</label>
                                                    <input id="trails-link-name" type="text" className="input-field" value={name}
                                                        onChange={e => setName(e.target.value)} placeholder="e.g. Google" />
                                                </div>
                                                <div className="flex flex-col gap-2">
                                                    <label className="text-[10px] font-bold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }} htmlFor="trails-link-for">What it is about</label>
                                                    <input id="trails-link-for" type="text" className="input-field" value={forField}
                                                        onChange={e => setForField(e.target.value)} placeholder="e.g. Frontend role" />
                                                </div>
                                                <button onClick={createLink} disabled={!name.trim() || !forField.trim()}
                                                    className="btn btn-primary w-full py-3.5 mt-1">
                                                    Create link
                                                </button>
                                                <p className="text-[11px] leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                                                    New links email you the moment they are opened, with a button
                                                    straight to that visit.
                                                </p>
                                            </div>
                                        </div>

                                        {links.length === 0 ? (
                                            <div className="glass-surface rounded-3xl border-dashed p-12 text-center text-sec">
                                                No links yet.
                                            </div>
                                        ) : (
                                        <Reflow className="grid gap-4" style={{
                                            gridTemplateColumns: windowWidth >= 720 ? 'repeat(auto-fit, minmax(320px, 1fr))' : 'minmax(0, 1fr)',
                                        }} items={links} keyOf={link => link.id} render={link => (
                                                <div className="glass-panel p-5 sm:p-6 flex flex-col gap-4">
                                                    <div className="flex justify-between items-start gap-3">
                                                        <div className="flex flex-col min-w-0">
                                                            <h3 className="font-bold text-lg leading-tight truncate">{link.Name}</h3>
                                                            <p className="text-xs mt-0.5 truncate" style={{ color: 'var(--text-muted)' }}>{link.For}</p>
                                                        </div>
                                                        <button onClick={e => openMenu(e, link.id)} aria-label={`Options for ${link.Name}`}
                                                            className="p-1 shrink-0 cursor-pointer transition-colors hover:text-blue-500" style={{ color: 'var(--text-muted)' }}>
                                                            <MoreVertical size={18} />
                                                        </button>
                                                    </div>

                                                    <div className="flex items-center gap-3 p-3 rounded-xl border"
                                                        style={{ background: isDark ? 'rgba(0,0,0,0.25)' : 'rgba(0,0,0,0.03)', borderColor: 'var(--card-border)' }}>
                                                        <code className="text-[10px] font-mono flex-1 truncate" style={{ color: 'var(--text-muted)' }}>{link.url}</code>
                                                        <button onClick={() => copyToClipboard(link.url, link.id)} aria-label="Copy link"
                                                            className="cursor-pointer transition-colors hover:text-blue-500" style={{ color: 'var(--text-muted)' }}>
                                                            {copied === link.id ? <Check size={15} className="text-green-500" /> : <Copy size={15} />}
                                                        </button>
                                                    </div>

                                                    <div className="flex items-center gap-4 text-[11px] font-bold tabular-nums" style={{ color: 'var(--text-muted)' }}>
                                                        <span className="flex items-center gap-1.5"><Eye size={13} />{link.Opens || 0} opens</span>
                                                        <span className="flex items-center gap-1.5"><Footprints size={13} />{link.Sessions || 0} visits</span>
                                                        {link.LastOpenAt ? (
                                                            <span className="truncate">{new Date(link.LastOpenAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}</span>
                                                        ) : null}
                                                    </div>

                                                    <div className="flex items-center gap-2 flex-wrap">
                                                        <button
                                                            onClick={() => patchLink(link.id, { Notify: link.Notify === false }, link.Notify === false ? 'You will be emailed on every open.' : 'Notifications off for this link.')}
                                                            className="inline-flex items-center gap-1.5 px-2.5 h-8 rounded-lg text-[10px] font-bold cursor-pointer transition-colors"
                                                            style={{
                                                                background: link.Notify !== false ? 'rgba(59,130,246,0.14)' : (isDark ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.04)'),
                                                                color: link.Notify !== false ? '#3b82f6' : 'var(--text-muted)',
                                                            }}
                                                        >
                                                            {link.Notify !== false ? <BellRing size={13} /> : <BellOff size={13} />}
                                                            {link.Notify !== false ? 'Emails on' : 'Emails off'}
                                                        </button>
                                                        {link.Tailor?.AutoCv && (
                                                            <span className="inline-flex items-center gap-1.5 px-2.5 h-8 rounded-lg text-[10px] font-bold"
                                                                style={{ background: 'rgba(245,158,11,0.14)', color: '#f59e0b' }}>
                                                                <FileText size={13} /> CV opens itself
                                                            </span>
                                                        )}
                                                        {(link.Tailor?.Pinned?.length || 0) > 0 && (
                                                            <span className="inline-flex items-center gap-1.5 px-2.5 h-8 rounded-lg text-[10px] font-bold"
                                                                style={{ background: 'rgba(16,185,129,0.14)', color: '#10b981' }}>
                                                                <Briefcase size={13} /> {link.Tailor.Pinned.length} pinned
                                                            </span>
                                                        )}
                                                        <button
                                                            onClick={() => { setLinkFilter(link.id); setStoryFilter('all'); setView('stories'); }}
                                                            disabled={!link.Sessions}
                                                            className="ml-auto inline-flex items-center gap-1.5 px-3 h-8 rounded-lg text-[10px] font-bold cursor-pointer transition-colors disabled:opacity-40 disabled:cursor-default"
                                                            style={{ background: 'rgba(168,85,247,0.14)', color: '#a855f7' }}
                                                        >
                                                            See visits <ArrowRight size={12} />
                                                        </button>
                                                    </div>
                                                </div>
                                            )} />
                                        )}
                                    </div>
                                </div>
                            </div>
    );
}
