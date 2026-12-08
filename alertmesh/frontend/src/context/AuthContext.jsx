
import {
    createContext,
    useContext,
    useEffect,
    useState
} from "react";

import api, { setAccessToken } from "../services/api";

const AuthContext = createContext(null);

export const AuthProvider = ({ children }) => {
    const [user, setUser] = useState(null);
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        let active = true;

        const restoreSession = async () => {
            try {
                const refreshResponse = await api.post("/auth/refresh");

                setAccessToken(refreshResponse.data.accessToken);

                const userResponse = await api.get("/auth/me");

                if (active) {
                    setUser(userResponse.data.user);
                }
            } catch {
                setAccessToken(null);

                if (active) {
                    setUser(null);
                }
            } finally {
                if (active) {
                    setLoading(false);
                }
            }
        };

        restoreSession();

        const handleExpired = () => {
            setAccessToken(null);
            setUser(null);
        };

        window.addEventListener("auth:expired", handleExpired);

        return () => {
            active = false;
            window.removeEventListener("auth:expired", handleExpired);
        };
    }, []);

    const login = async (email, password) => {
        const response = await api.post("/auth/login", {
            email,
            password
        });

        setAccessToken(response.data.accessToken);
        setUser(response.data.user);

        return response.data.user;
    };

    const register = async (name, email, password) => {
        const response = await api.post("/auth/register", {
            name,
            email,
            password
        });

        return response.data;
    };

    const logout = async () => {
        try {
            await api.post("/auth/logout");
        } finally {
            setAccessToken(null);
            setUser(null);
        }
    };

    return (
        <AuthContext.Provider
            value={{
                user,
                loading,
                login,
                register,
                logout,
                isAuthenticated: Boolean(user)
            }}
        >
            {children}
        </AuthContext.Provider>
    );
};

export const useAuth = () => {
    const context = useContext(AuthContext);

    if (!context) {
        throw new Error("useAuth must be used inside AuthProvider");
    }

    return context;
};
