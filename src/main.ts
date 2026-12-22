import './style.css';
import './app/app.css';
import './score/score.css';
import { mountApp } from './app/app.ts';
import { captureInstallPrompt } from './app/install.ts';

captureInstallPrompt();

const app = document.querySelector<HTMLElement>('#app');
if (app) void mountApp(app);
