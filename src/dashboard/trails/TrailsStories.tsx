import { Filter, Plus, Search } from 'lucide-react';
import { DeviceIcon, Flag, isLive } from './Story';
import { formatMs, sawBookPage, sentLabel } from '../../lib/analytics/types';
import { STORY_FILTERS, type TrailsState } from './useTrails';

export default function TrailsStories({ s }: { s: TrailsState }) {
    const {
        isDark,
        sessions,
        links,
        storyFilter,
        setStoryFilter,
        search,
        setSearch,
        linkFilter,
        setLinkFilter,
        setOpenStoryId,
        visibleStories,
    } = s;
    return (
                            <div className="flex flex-col h-full min-h-0">
                                {/* The title, the filters and the search stay put. Only the
                                    rows underneath move, which is the thing you are reading. */}
                                <div className="shrink-0 flex flex-col gap-4 pb-4">
                                    {/* filters */}
                                    <div className="flex items-center gap-3 flex-wrap">
                                        <div className="flex items-center gap-1.5 flex-wrap">
                                            {STORY_FILTERS.map(f => (
                                                <button
                                                    key={f.id}
                                                    onClick={() => setStoryFilter(f.id)}
                                                    className="px-3 h-9 rounded-xl text-xs font-bold cursor-pointer transition-colors"
                                                    style={{
                                                        background: storyFilter === f.id
                                                            ? (isDark ? 'rgba(59,130,246,0.18)' : 'rgba(59,130,246,0.1)')
                                                            : (isDark ? 'rgba(255,255,255,0.04)' : 'rgba(0,0,0,0.03)'),
                                                        color: storyFilter === f.id ? '#3b82f6' : 'var(--text-muted)',
                                                    }}
                                                >
                                                    {f.label}
                                                </button>
                                            ))}
                                        </div>

                                        <div className="relative flex-1 min-w-[180px]">
                                            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" style={{ color: 'var(--text-muted)' }} />
                                            <input
                                                type="text"
                                                value={search}
                                                onChange={e => setSearch(e.target.value)}
                                                placeholder="Country, browser, link…"
                                                aria-label="Search visits"
                                                className="w-full h-9 rounded-xl border pl-9 pr-3 text-xs outline-none transition-colors focus:border-blue-500"
                                                style={{
                                                    backgroundColor: isDark ? 'rgba(255,255,255,0.04)' : '#fff',
                                                    borderColor: isDark ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.08)',
                                                    color: isDark ? '#fff' : '#000',
                                                }}
                                            />
                                        </div>

                                        {linkFilter && (
                                            <button
                                                onClick={() => setLinkFilter(null)}
                                                className="inline-flex items-center gap-1.5 px-3 h-9 rounded-xl text-xs font-bold cursor-pointer"
                                                style={{ background: 'rgba(168,85,247,0.14)', color: '#a855f7' }}
                                            >
                                                <Filter size={13} />
                                                {links.find(l => l.id === linkFilter)?.Name || 'Link'}
                                                <Plus size={13} className="rotate-45" />
                                            </button>
                                        )}
                                    </div>
                                </div>

                                {/* the list - the only part that scrolls */}
                                <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar pr-1 pb-12">
                                    {visibleStories.length === 0 ? (
                                        <div className="glass-surface rounded-3xl border-dashed p-12 text-center text-sec">
                                            {sessions.length === 0
                                                ? 'No visits recorded yet. The first one shows up here the moment it happens.'
                                                : 'Nothing matches that filter.'}
                                        </div>
                                    ) : (
                                        <div className="flex flex-col gap-2">
                                            {visibleStories.map(story => {
                                                const live = isLive(story);
                                                const when = story.StartedAt
                                                    ? new Date(story.StartedAt).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
                                                    : 'Before the rewrite';
                                                const projectCount = Object.keys(story.Projects || {}).length;
                                                const socialCount = Object.keys(story.Socials || {}).length;
                                                const deepest = Math.round(
                                                    Object.values(story.Scroll || {}).reduce((top, pct) => Math.max(top, pct), 0),
                                                );
                                                // What they actually did. These used to be crammed into the
                                                // subtitle; as chips they fill the middle of the row, which
                                                // was dead space between the name and the duration.
                                                const did: { label: string; tint: string }[] = [];
                                                if (projectCount) did.push({ label: `${projectCount} project${projectCount === 1 ? '' : 's'}`, tint: '16,185,129' });
                                                if (story.Cv?.Opens) did.push({ label: 'CV', tint: '245,158,11' });
                                                // /book and the contact modal are two ways in, so each keeps its own chip.
                                                if (story.Contact?.Sent) {
                                                    did.push({ label: sentLabel(story.Contact.Sent), tint: story.Contact.Sent === 'book' ? '14,165,233' : '236,72,153' });
                                                } else if (story.Contact?.Opens) {
                                                    did.push({ label: 'opened contact', tint: '236,72,153' });
                                                }
                                                if (sawBookPage(story) && story.Contact?.Sent !== 'book') did.push({ label: 'saw /book', tint: '14,165,233' });
                                                if (socialCount) did.push({ label: `${socialCount} social${socialCount === 1 ? '' : 's'}`, tint: '139,92,246' });

                                                return (
                                                    <button
                                                        key={story.Id}
                                                        onClick={() => setOpenStoryId(story.Id)}
                                                        className="w-full text-left flex items-center gap-3 sm:gap-4 px-4 py-3.5 rounded-2xl border cursor-pointer transition-colors"
                                                        style={{
                                                            background: isDark ? 'rgba(255,255,255,0.02)' : '#fff',
                                                            borderColor: live ? 'rgba(34,197,94,0.35)' : 'var(--card-border)',
                                                        }}
                                                        onMouseEnter={e => { e.currentTarget.style.background = isDark ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.02)'; }}
                                                        onMouseLeave={e => { e.currentTarget.style.background = isDark ? 'rgba(255,255,255,0.02)' : '#fff'; }}
                                                    >
                                                        <span className="w-9 h-9 rounded-xl grid place-items-center shrink-0 text-base"
                                                            style={{ background: isDark ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.04)', color: 'var(--text-muted)' }}>
                                                            <Flag code={story.Geo?.Code} fallback={<DeviceIcon type={story.Device?.Type} size={16} />} />
                                                        </span>

                                                        <span className="flex flex-col min-w-0 gap-0.5" style={{ flex: '1 1 200px' }}>
                                                            <span className="flex items-center gap-2 min-w-0">
                                                                <span className="text-sm font-bold truncate" style={{ color: isDark ? '#fff' : '#000' }}>
                                                                    {story.Geo?.Country || 'Somewhere'}
                                                                </span>
                                                                {story.Link && (
                                                                    <span className="px-1.5 py-0.5 rounded-md text-[9px] font-black tracking-wide shrink-0"
                                                                        style={{ background: 'rgba(168,85,247,0.14)', color: '#a855f7' }}>
                                                                        {story.Link.Name.toUpperCase()}
                                                                    </span>
                                                                )}
                                                                {live && (
                                                                    <span className="w-1.5 h-1.5 rounded-full shrink-0 animate-pulse" style={{ background: '#22c55e' }} />
                                                                )}
                                                            </span>
                                                            <span className="text-[11px] truncate" style={{ color: 'var(--text-muted)' }}>
                                                                {when} · {story.Entry?.Ref ? `from ${story.Entry.Ref}` : 'direct'}
                                                            </span>
                                                        </span>

                                                        <span className="hidden xl:flex items-center gap-1.5 min-w-0 overflow-hidden" style={{ flex: '1 1 240px' }}>
                                                            {did.length ? did.map(chip => (
                                                                <span
                                                                    key={chip.label}
                                                                    className="px-2 h-6 inline-flex items-center rounded-md text-[10px] font-bold whitespace-nowrap shrink-0"
                                                                    style={{ background: `rgba(${chip.tint},0.14)`, color: `rgb(${chip.tint})` }}
                                                                >
                                                                    {chip.label}
                                                                </span>
                                                            )) : (
                                                                <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>just looked around</span>
                                                            )}
                                                        </span>

                                                        {/* how far down the page they actually got */}
                                                        <span className="hidden 2xl:flex items-center gap-2 shrink-0 w-[86px]"
                                                            title={deepest > 0 ? `Read ${deepest}% of the way down` : undefined}>
                                                            {deepest > 0 && (
                                                                <>
                                                                    <span className="h-1.5 flex-1 rounded-full overflow-hidden"
                                                                        style={{ background: isDark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.06)' }}>
                                                                        <span className="block h-full rounded-full"
                                                                            style={{ width: `${Math.min(100, deepest)}%`, background: '#3b82f6' }} />
                                                                    </span>
                                                                    <span className="text-[10px] font-bold tabular-nums w-7 text-right" style={{ color: 'var(--text-muted)' }}>
                                                                        {deepest}%
                                                                    </span>
                                                                </>
                                                            )}
                                                        </span>

                                                        <span className="hidden sm:flex items-center gap-1.5 text-[11px] font-semibold shrink-0" style={{ color: 'var(--text-muted)' }}>
                                                            <DeviceIcon type={story.Device?.Type} size={13} />
                                                            {story.Device?.Browser || '?'}
                                                        </span>

                                                        <span className="text-xs font-black tabular-nums shrink-0 w-14 text-right"
                                                            style={{ color: story.ActiveMs > 60_000 ? '#22c55e' : 'var(--text-muted)' }}>
                                                            {formatMs(story.ActiveMs || 0)}
                                                        </span>
                                                    </button>
                                                );
                                            })}
                                        </div>
                                    )}
                                </div>
                            </div>
    );
}
