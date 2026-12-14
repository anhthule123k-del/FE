
import AsyncStorage from "@react-native-async-storage/async-storage";
import Constants from "expo-constants";
import { Platform } from "react-native";

// =====================================================
// CẤU HÌNH API (TỰ ĐỘNG NHẬN DIỆN IP WIFI CỦA MÁY CHẠY EXPO)
// =====================================================

function resolveApiBaseUrl(): string {
  const envUrl = process.env.EXPO_PUBLIC_API_URL;
  if (envUrl && envUrl.trim()) {
    return envUrl.trim().replace(/\/+$/, "");
  }

  if (
    Platform.OS === "web" &&
    typeof window !== "undefined" &&
    window.location?.hostname
  ) {
    return `http://${window.location.hostname}:3000/api`;
  }

  const hostUri =
    Constants.expoConfig?.hostUri ||
    (Constants as any).manifest2?.extra?.expoGo?.debuggerHost;

  if (hostUri) {
    let host = String(hostUri).split(":")[0]?.trim();
    if (host) {
      if (
        Platform.OS === "android" &&
        (host === "localhost" || host === "127.0.0.1")
      ) {
        host = "10.0.2.2";
      }
      return `http://${host}:3000/api`;
    }
  }

  return "http://192.168.1.33:3000/api";
}

export const API_BASE_URL = resolveApiBaseUrl();

// Không sử dụng ID cố định để xác định bệnh nhân.
// Lấy THONGTIN_ID từ benhNhanDangChon trong AuthContext.
export const THONG_TIN_ID = 1;

export const SESSION_KEY = "happycare.user";
const CLIENT_ERROR_QUEUE_KEY = "happycare.client-error-queue";
let flushingClientErrors = false;

type ClientErrorEntry = {
  id: string;
  message: string;
  stack?: string;
  context: string;
};

async function dongBoLogLoiClient() {
  if (flushingClientErrors) return;
  flushingClientErrors = true;
  try {
    const raw = await AsyncStorage.getItem(CLIENT_ERROR_QUEUE_KEY);
    const queue: ClientErrorEntry[] = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(queue) || !queue.length) return;

    const sessionRaw = await AsyncStorage.getItem(SESSION_KEY);
    const token = sessionRaw ? String(JSON.parse(sessionRaw)?.token || "") : "";
    const sentIds: string[] = [];
    for (const entry of queue) {
      try {
        const response = await fetch(`${API_BASE_URL}/logs/client`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify(entry),
        });
        if (!response.ok) break;
        sentIds.push(entry.id);
      } catch {
        break;
      }
    }

    if (sentIds.length) {
      const remaining = queue.filter((entry) => !sentIds.includes(entry.id));
      await AsyncStorage.setItem(CLIENT_ERROR_QUEUE_KEY, JSON.stringify(remaining));
    }
  } catch (error) {
    console.warn("Không thể đồng bộ log lỗi thiết bị:", error);
  } finally {
    flushingClientErrors = false;
  }
}

export async function guiLoiClient(error: unknown, context: string) {
  const err = error instanceof Error ? error : new Error(String(error));
  const entry: ClientErrorEntry = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
    message: err.message.slice(0, 2000),
    stack: err.stack?.slice(0, 8000),
    context: context.slice(0, 300),
  };
  try {
    const raw = await AsyncStorage.getItem(CLIENT_ERROR_QUEUE_KEY);
    const queue: ClientErrorEntry[] = raw ? JSON.parse(raw) : [];
    const safeQueue = Array.isArray(queue) ? queue : [];
    await AsyncStorage.setItem(
      CLIENT_ERROR_QUEUE_KEY,
      JSON.stringify([...safeQueue, entry].slice(-20))
    );
    await dongBoLogLoiClient();
  } catch (loggingError) {
    console.warn("Không thể lưu log lỗi thiết bị:", loggingError);
  }
}

// =====================================================
// HÀM GỌI API
// =====================================================

export async function api(
  path: string,
  options: RequestInit = {}
) {
  const headers = new Headers(options.headers || {});
  const body = options.body;

  try {
    const raw = await AsyncStorage.getItem(SESSION_KEY);
    const session = raw ? JSON.parse(raw) : null;

    const token = String(session?.token || "").trim();

    console.log("[API AUTH]", path, {
      hasSession: !!raw,
      hasToken: !!token,
      tokenLength: token.length,
      userPhone: session?.user?.SODIENTHOAI || null,
      vaiTro: session?.vaiTro || session?.user?.VAI_TRO || null,
    });

    if (token) {
      headers.set("Authorization", `Bearer ${token}`);
    } else {
      headers.delete("Authorization");
    }
  } catch (error) {
    console.error("[API AUTH ERROR]", error);
    throw new Error("Không thể đọc thông tin đăng nhập.");
  }

  if (body instanceof FormData) {
    headers.delete("Content-Type");
  } else if (body !== undefined && body !== null) {
    headers.set("Content-Type", "application/json");
  }

  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      ...options,
      headers,
    });
  } catch (error) {
    void guiLoiClient(error, `${options.method || "GET"} ${path}`);
    throw error;
  }

  if (response.status === 204) {
    return null;
  }

  const rawText = await response.text();
  let data: any = null;

  if (rawText) {
    try {
      data = JSON.parse(rawText);
    } catch {
      if (!response.ok) {
        const error = new Error(`HTTP ${response.status}: Máy chủ trả về phản hồi không hợp lệ.`);
        void guiLoiClient(error, `${options.method || "GET"} ${path}`);
        throw error;
      }
      return rawText;
    }
  }

  if (!response.ok) {
    console.error("[API ERROR]", path, response.status, data);
    const error = new Error(data?.message || `HTTP ${response.status}`);
    void guiLoiClient(error, `${options.method || "GET"} ${path} (${response.status})`);
    throw error;
  }

  if (path !== "/logs/client") void dongBoLogLoiClient();
  return data;
}

// =====================================================
// THÔNG TIN TÀI KHOẢN ĐĂNG NHẬP
// =====================================================

// Lấy thông tin tài khoản hiện tại từ TAIKHOAN
export async function layThongTinTaiKhoan() {
  return api("/thong-tin/me", {
    method: "GET",
  });
}

// Cập nhật thông tin tài khoản hiện tại trong TAIKHOAN
export async function capNhatThongTinTaiKhoan(data: {
  hoTen: string;
  email?: string;
  anhDaiDienUrl?: string;
}) {
  return api("/thong-tin/me", {
    method: "PUT",
    body: JSON.stringify(data),
  });
}
