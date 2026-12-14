import { installGuestUserscripts } from './userscripts/guest';
import { installMacIme } from './imePreload';

installGuestUserscripts();
installMacIme(false);
