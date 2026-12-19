import { restoreNativeSave } from './native/app';

// In the iPhone app, the save backup has to be back in place before anything reads the save;
// in a browser this resolves at once.
void restoreNativeSave().finally(() => import('./main'));
