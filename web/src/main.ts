import './i18n/locale';
import { mount } from 'svelte';
import './styles/global.css';
import { installFlagPreviews } from './lib/flag-preview';
import { startFrameMeter } from './lib/orbit/frame-meter.svelte';
import App from './App.svelte';
import AccountApp from './accounts/AccountApp.svelte';

const target = document.getElementById('app');
// The local renderer can import the local copy of an entry already running from Pages.
if (target && !target.hasAttribute('data-geoaissr-mounted')) {
  target.setAttribute('data-geoaissr-mounted', '');
  installFlagPreviews();
  startFrameMeter();
  mount(document.documentElement.hasAttribute('data-account-rooms') ? AccountApp : App, { target });
}
