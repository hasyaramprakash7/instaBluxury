const BASE = ((import.meta.env && import.meta.env.VITE_API_URL) || "").replace(/\/$/, "");

export const getToken = () => localStorage.getItem("bluxury_tok") || "";
export const setToken = (t) => (t ? localStorage.setItem("bluxury_tok", t) : localStorage.removeItem("bluxury_tok"));

export class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export async function api(path, { method = "GET", body, form, signal } = {}) {
  const headers = {};
  const tok = getToken();
  if (tok) headers.Authorization = `Bearer ${tok}`;
  let payload;
  if (form) payload = form;
  else if (body !== undefined) {
    headers["Content-Type"] = "application/json";
    payload = JSON.stringify(body);
  }
  const res = await fetch(`${BASE}/api${path}`, { method, headers, body: payload, signal });
  let data = null;
  try {
    data = await res.json();
  } catch {}
  if (!res.ok) throw new ApiError(res.status, data?.error || `Request failed (${res.status})`);
  return data;
}

// Upload with progress (XMLHttpRequest gives upload progress events; fetch does not)
export function uploadFile(file, onProgress) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `${BASE}/api/upload`);
    const tok = getToken();
    if (tok) xhr.setRequestHeader("Authorization", `Bearer ${tok}`);
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress && onProgress(e.loaded / e.total);
    xhr.onload = () => {
      let data = {};
      try {
        data = JSON.parse(xhr.responseText);
      } catch {}
      if (xhr.status >= 200 && xhr.status < 300) resolve(data);
      else reject(new ApiError(xhr.status, data.error || "Upload failed"));
    };
    xhr.onerror = () => reject(new ApiError(0, "Network error while uploading"));
    const fd = new FormData();
    fd.append("file", file, file.name || "upload");
    xhr.send(fd);
  });
}

export const eventsUrl = () => `${BASE}/api/events${getToken() ? `?token=${encodeURIComponent(getToken())}` : ""}`;
