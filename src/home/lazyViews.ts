import { lazy } from 'react';
import { preloadable } from '../lib/preloadable';

// Code-split everything that isn't part of the first paint (home = Hero + Navbar).
// Each chunk loads on demand: section views load on navigation (hidden behind the
// page-transition curtain), modals load when first opened, and SecretPage/Dashboard
// load after explicit navigation. This keeps the eager bundle small for fast TBT.
// SecretPage pulls firebase/auth + firebase/functions; Dashboard pulls recharts +
// react-easy-crop + anime.js - none of which belong in the first-paint bundle.
export const Stack = lazy(() => import('./Stack'));
export const ProjectsHub = lazy(() => import('./projects/ProjectsHub'));
export const MContact = preloadable(() => import('./contact/Contact'));
export const MCV = preloadable(() => import('./CV'));
export const MProjectView = lazy(() => import('./projects/ProjectView'));
export const MContributorView = lazy(() => import('./projects/ContributorView'));
export const SecretPage = lazy(() => import('./SecretPage'));
export const Dashboard = lazy(() => import('../dashboard/Dashboard'));
