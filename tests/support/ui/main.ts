import { mount } from 'svelte';
import '#lib/ui/theme.css';
import '#lib/ui/base.css';
import Demo from './Demo.svelte';

mount(Demo, { target: document.body });
