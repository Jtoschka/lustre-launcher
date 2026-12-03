import { API_URL } from '../api/config';
import { decorateDownloadUrl } from './extSlots';

/** Прямые ссылки на установочные файлы: сервер отвечает редиректом на свежий файл релиза,
 *  браузер сразу начинает загрузку и остаётся на текущей странице. */
export const DOWNLOAD_WINDOWS_URL = `${API_URL}/download/windows`;
export const DOWNLOAD_ANDROID_URL = `${API_URL}/download/android`;

/** Ссылки для кнопок «Скачать» (закрытая часть сборки может дополнить их своими параметрами) */
export const downloadWindowsUrl = () => decorateDownloadUrl(DOWNLOAD_WINDOWS_URL);
export const downloadAndroidUrl = () => decorateDownloadUrl(DOWNLOAD_ANDROID_URL);
