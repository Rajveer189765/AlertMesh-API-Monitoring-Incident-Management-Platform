
import axios from "axios";

import { API_URL, getAccessToken, getSession, refreshSession } from "./session";

const api = axios.create({
    baseURL: API_URL,
    withCredentials: true,
    headers: {
        "Content-Type": "application/json"
    }
});

api.interceptors.request.use((config) => {
    const accessToken = getAccessToken();

    config._session = getSession();

    if (accessToken) {
        config.headers.Authorization = `Bearer ${accessToken}`;
    }

    return config;
});

api.interceptors.response.use(
    (response) => response,
    async (error) => {
        const originalRequest = error.config;

        if (
            error.response?.status !== 401 ||
            !originalRequest ||
            originalRequest._retry ||
            // The user signed out or in since then.
            originalRequest._session !== getSession() ||
            originalRequest.url?.includes("/auth/register")
        ) {
            return Promise.reject(error);
        }

        originalRequest._retry = true;

        const accessToken = getAccessToken();
        const isOldToken = accessToken &&
            originalRequest.headers.Authorization !== `Bearer ${accessToken}`;

        // With an old token, a refresh has already happened in the meantime.
        if (!isOldToken) await refreshSession();

        // The request interceptor adds the new token.
        return api(originalRequest);
    }
);

export default api;
