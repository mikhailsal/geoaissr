import { mount } from 'svelte';
import './styles/global.css';
import App from './App.svelte';

const target = document.getElementById('app');
// The local renderer can import the local copy of an entry already running from Pages.
if (target && !target.hasAttribute('data-geoaissr-mounted')) {
  target.setAttribute('data-geoaissr-mounted', '');
  mount(App, { target });
}
