import { provideIsoDateAdapter } from './app/shared/forms/iso-date-adapter';

/** App-wide providers that every unit test gets, as app.config.ts gives them to the app. */
export default [...provideIsoDateAdapter()];
