import { Suspense } from 'react';
import { AnimatePresence, LayoutGroup, motion, MotionConfig } from 'motion/react';
import Hero from './Hero';
import Navbar from './Navbar';
import PageTransition from './PageTransition';
import { ChevronRight } from 'lucide-react';
import LoadingCurtain from '../ui/LoadingCurtain';
import { Algorithm } from './Algorithm';
import TailorNote from './TailorNote';
import { SettingsProvider } from './SettingsContext';
import ErrorBoundary from '../ui/ErrorBoundary';
import { MContact, MContributorView, MCV, MProjectView, ProjectsHub, Stack } from './lazyViews';
import { isKept, sectionErrorFallback, viewKey } from './appSections';
import { useApp } from './useApp';

const noop = () => { };

// Fallback for the modal-level error boundaries. The modal chunks are lazy-loaded
// the first time each modal opens; on a tab left open across a redeploy the old
// hashed chunk is gone (the release swap deletes it) and the import() rejects.
// Without a boundary that throw unmounts the entire SPA - so each modal Suspense
// gets this recoverable reload prompt instead.
const modalErrorFallback = (
  <div style={{
    position: 'fixed', inset: 0, zIndex: 1400, display: 'flex',
    alignItems: 'center', justifyContent: 'center', padding: 24,
    background: 'rgba(0,0,0,0.3)', backdropFilter: 'blur(8px)', WebkitBackdropFilter: 'blur(8px)',
  }}>
    <div style={{
      display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 16,
      padding: 28, borderRadius: 20, textAlign: 'center', maxWidth: 360,
      background: 'var(--card-bg)', border: '1px solid var(--section-border)', color: 'var(--text-primary)',
    }}>
      <p style={{ margin: 0, fontWeight: 600 }}>Couldn&apos;t open this - the app was just updated.</p>
      <button
        onClick={() => window.location.reload()}
        style={{
          padding: '10px 20px', borderRadius: 12, border: '1px solid var(--section-border)',
          background: 'var(--card-bg)', color: 'var(--text-primary)', cursor: 'pointer', fontWeight: 600,
        }}
      >
        Reload
      </button>
    </div>
  </div>
);

function App() {
  const s = useApp();
  const {
    booted,
    currentSection,
    jump,
    isTransitioning,
    nextSection,
    mobileActiveSection,
    mobileScrollRef,
    mobileScroll,
    isMounted,
    isContactModalOpen,
    setIsDataReady,
    isCVModalOpen,
    selectedProject,
    showProjectModal,
    setShowProjectModal,
    selectedContributor,
    showContributorModal,
    setShowContributorModal,
    appLoading,
    warming,
    handleHeroAnimationComplete,
    direction,
    navigateTo,
    handleNavbarNav,
    handleCurtainMoving,
    handleTransitionComplete,
    openContactModal,
    closeContactModal,
    openCVModal,
    closeCVModal,
    handleProjectClick,
    handleContributorClick,
    heroReady,
    shownView,
    keptView,
    renderSection,
    hubRef,
    sectionMotion,
    handleTouchStart,
    handleTouchMove,
    handleTouchEnd,
    mainRef,
  } = s;
  return (
    // reducedMotion="user": with the system's reduced-motion setting, motion drops every
    // transform animation (opacity still plays), and the sections cross-fade (above).
    <MotionConfig reducedMotion="user">
    <SettingsProvider>
    <main
      ref={mainRef}
      className="relative w-full h-screen overflow-hidden"
      data-switching={isTransitioning || undefined}
      style={{ touchAction: 'pan-y' }}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
    >
      {/* The loading curtain over the whole page. Drawn here, not portaled to <body>, so it
          is in the prerendered HTML from the first paint. */}
      <LoadingCurtain open={appLoading} />
      {/* The phone page never changes the current section - it scrolls - so the recorder
          has to be told what the scroll-spy sees, or every phone visit reads as though
          the reader never left home no matter how far down they got. */}
      {booted && <Algorithm currentSection={mobileScroll ? mobileActiveSection : currentSection} isContactOpen={isContactModalOpen} onNavigate={navigateTo} />}
      <TailorNote />

      {(currentSection === 'home' || currentSection === 'view_link' || currentSection === 'dashboard' || currentSection === 'secret') && (
        <div className="blob-container" style={{ zIndex: 0 }}>
          <div className="blob blob-1"></div>
          <div className="blob blob-2"></div>
          <div className="blob blob-3"></div>
          <div className="blob blob-4"></div>
          <div className="blob blob-5"></div>
          <div className="blob blob-6"></div>
        </div>
      )}

      {mobileScroll ? (
        // Phone: Home, Stack and Projects in ONE smooth-scrolling page - no curtain, no
        // slide, no swipe-swap. `isolate` traps each section's internal z-index (e.g. Hero's
        // z-[5000]) below the fixed navbar (z-50), same job the motion transform did above.
        <div
          ref={mobileScrollRef}
          id="mobile-scroll"
          className="absolute inset-0 w-full h-full overflow-y-auto overflow-x-hidden custom-scrollbar isolate"
        >
          <ErrorBoundary fallback={sectionErrorFallback}>
            <section id="mobsec-home" data-mobsec="home" className="relative min-h-screen isolate">
              <Hero onLoaded={() => setIsDataReady(true)} onAnimationComplete={handleHeroAnimationComplete} isReady={!appLoading} onOpenContact={openContactModal} />
            </section>
            <section id="mobsec-stack" data-mobsec="stack" className="relative min-h-screen isolate">
              {isMounted('stack') && <Suspense fallback={null}><Stack /></Suspense>}
            </section>
            <section id="mobsec-projects" data-mobsec="projects" className="relative min-h-screen isolate">
              {isMounted('projects') && (
                <Suspense fallback={null}><ProjectsHub ref={hubRef} isTransitioning={false} embedded /></Suspense>
              )}
            </section>
          </ErrorBoundary>
        </div>
      ) : (
      <>
      {keptView('home', (
        <Hero onLoaded={() => setIsDataReady(true)} onAnimationComplete={handleHeroAnimationComplete} isReady={heroReady} onOpenContact={openContactModal} />
      ))}
      {keptView('stack', <Suspense fallback={null}><Stack active={shownView === 'stack'} /></Suspense>)}
      {keptView('projects', (
        <Suspense fallback={null}><ProjectsHub ref={hubRef} isTransitioning={isTransitioning} active={shownView === 'projects'} /></Suspense>
      ))}
      <AnimatePresence initial={false} custom={direction} mode="popLayout">
        {!isKept(shownView) && <motion.div
          key={viewKey(currentSection)}
          id={`section-${currentSection}`}
          custom={direction}
          variants={sectionMotion.variants}
          initial={jump ? false : 'enter'}
          animate="center"
          exit="exit"
          transition={sectionMotion.transition}
          // No explicit z-index: the page content must sit BELOW the chrome
          // (navbar z-50, secret button z-40, PageTransition curtain z-50) and
          // below the body-portaled tooltips (z-60) + modals (z-1400+).
          // framer-motion's transform already creates a stacking context here,
          // so the section's internal z-indexes (e.g. Hero's z-[5000]) stay
          // trapped within this layer and don't leak above the chrome.
          className="absolute inset-0 w-full h-full overflow-y-auto custom-scrollbar"
        >
          <ErrorBoundary fallback={sectionErrorFallback}>
            {renderSection()}
          </ErrorBoundary>
        </motion.div>}
      </AnimatePresence>
      </>
      )}
      {currentSection !== 'secret' && (
        <button
          onClick={() => navigateTo('secret')}
          style={{
            position: 'fixed',
            right: 0,
            top: '50%',
            transform: 'translateY(-50%)',
            backgroundColor: 'rgba(255, 255, 255, 0.1)',
            backdropFilter: 'blur(8px)',
            WebkitBackdropFilter: 'blur(8px)',
            border: '1px solid rgba(255, 255, 255, 0.2)',
            borderRight: 'none',
            borderTopLeftRadius: '12px',
            borderBottomLeftRadius: '12px',
            padding: '14px 8px',
            minWidth: 44,
            minHeight: 44,
            zIndex: 40,
            color: 'var(--text-muted)',
            transition: 'all 0.2s ease',
            boxShadow: '0 4px 12px rgba(0, 0, 0, 0.1)'
          }}
          onMouseEnter={(e) => {
            e.currentTarget.style.backgroundColor = 'rgba(255, 255, 255, 0.2)';
            e.currentTarget.style.color = 'var(--text-primary)';
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.backgroundColor = 'rgba(255, 255, 255, 0.1)';
            e.currentTarget.style.color = 'var(--text-muted)';
          }}
          aria-label="Go to Secret Page"
        >
          <ChevronRight size={20} />
        </button>
      )}
      {/* One layout group, so a modal's header icon and its navbar button's icon are one shared
          element: on desktop the icon flies from the navbar into the modal (DockIcon). */}
      <LayoutGroup>
        {(currentSection !== 'dashboard') && (
          <Navbar
            onNavigate={handleNavbarNav}
            currentSection={mobileScroll ? mobileActiveSection : currentSection}
            onOpenContact={openContactModal}
            isContactOpen={isContactModalOpen}
            onOpenCV={openCVModal}
            isCVOpen={isCVModalOpen}
          />
        )}
        <ErrorBoundary fallback={modalErrorFallback}>
          <Suspense fallback={null}>
            <AnimatePresence>
              {isContactModalOpen && (
                <MContact onClose={closeContactModal} />
              )}
            </AnimatePresence>
            {warming === 'contact' && !isContactModalOpen && <MContact warm onClose={noop} />}
          </Suspense>
        </ErrorBoundary>
        <ErrorBoundary fallback={modalErrorFallback}>
          <Suspense fallback={null}>
            <AnimatePresence>
              {isCVModalOpen && (
                <MCV onClose={closeCVModal} onProjectClick={handleProjectClick} />
              )}
            </AnimatePresence>
            {warming === 'cv' && !isCVModalOpen && <MCV warm onClose={noop} onProjectClick={noop} />}
          </Suspense>
        </ErrorBoundary>

        <ErrorBoundary fallback={modalErrorFallback}>
          <Suspense fallback={null}>
            <AnimatePresence>
              {showProjectModal && selectedProject && (
                <MProjectView
                  project={selectedProject}
                  onClose={() => setShowProjectModal(false)}
                  onContributorClick={handleContributorClick}
                />
              )}
            </AnimatePresence>
          </Suspense>
        </ErrorBoundary>

        <ErrorBoundary fallback={modalErrorFallback}>
          <Suspense fallback={null}>
            <AnimatePresence>
              {showContributorModal && selectedContributor && (
                <MContributorView
                  contributor={selectedContributor}
                  onClose={() => setShowContributorModal(false)}
                />
              )}
            </AnimatePresence>
          </Suspense>
        </ErrorBoundary>
      </LayoutGroup>
      <PageTransition
        isTransitioning={isTransitioning}
        onCurtainMoving={handleCurtainMoving}
        onTransitionComplete={handleTransitionComplete}
        nextSectionName={nextSection}
        direction={direction}
      />
    </main>
    </SettingsProvider>
    </MotionConfig>
  );
}

export default App;
