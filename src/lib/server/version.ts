/**
 * The version of the app, for example “1.0.1”. The release workflow writes it into the image; the images of
 * all other builds carry date and commit. Outside an image there is none.
 */
export const APP_VERSION = process.env.APP_VERSION?.trim() || 'development';
