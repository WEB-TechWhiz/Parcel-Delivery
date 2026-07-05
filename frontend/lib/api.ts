import axios, { AxiosInstance } from 'axios';

const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3000';

export interface LoginRequest {
  email: string;
  password: string;
}

export interface LoginResponse {
  accessToken: string;
  tokenType: string;
  expiresIn: number;
  user: {
    id: string;
    email: string;
    displayName: string;
  };
}

export interface Order {
  id: string;
  orderNumber: string;
  status: string;
  recipient: {
    name: string;
    phone: string;
    address: string;
    city: string;
    postalCode: string;
  };
  piiRevealed: boolean;
}

export interface PodUploadRequest {
  kind: 'DELIVERY_PHOTO' | 'SIGNATURE';
  contentType: 'image/jpeg' | 'image/png' | 'image/webp';
  sizeBytes: number;
  sha256: string;
}

export interface PodUploadResponse {
  assetId: string;
  uploadUrl: string;
  expiresIn: number;
  requiredHeaders: Record<string, string>;
}

export interface PodCompleteResponse {
  assetId: string;
  status: string;
}

export interface PodDownloadResponse {
  downloadUrl: string;
  expiresIn: number;
}

class ApiClient {
  private client: AxiosInstance;
  private token: string | null = null;

  constructor() {
    this.client = axios.create({
      baseURL: API_BASE_URL,
      headers: {
        'Content-Type': 'application/json',
      },
    });

    // Add request interceptor for auth token
    this.client.interceptors.request.use((config) => {
      if (this.token) {
        config.headers.Authorization = `Bearer ${this.token}`;
      }
      return config;
    });

    // Load token from localStorage if available
    if (typeof window !== 'undefined') {
      const stored = localStorage.getItem('accessToken');
      if (stored) {
        this.token = stored;
      }
    }
  }

  setToken(token: string | null) {
    this.token = token;
    if (token) {
      localStorage.setItem('accessToken', token);
    } else {
      localStorage.removeItem('accessToken');
    }
  }

  getToken(): string | null {
    return this.token;
  }

  async login(email: string, password: string): Promise<LoginResponse> {
    const response = await this.client.post<LoginResponse>('/v1/auth/login', {
      email,
      password,
    });
    this.setToken(response.data.accessToken);
    return response.data;
  }

  async getOrder(orderId: string): Promise<Order> {
    const response = await this.client.get<Order>(`/v1/orders/${orderId}`);
    return response.data;
  }

  async requestPodUpload(
    taskId: string,
    upload: PodUploadRequest
  ): Promise<PodUploadResponse> {
    const response = await this.client.post<PodUploadResponse>(
      `/v1/delivery-tasks/${taskId}/pod/upload`,
      upload
    );
    return response.data;
  }

  async completePodUpload(
    taskId: string,
    assetId: string
  ): Promise<PodCompleteResponse> {
    const response = await this.client.post<PodCompleteResponse>(
      `/v1/delivery-tasks/${taskId}/pod/${assetId}/complete`
    );
    return response.data;
  }

  async getPodDownloadUrl(
    taskId: string,
    assetId: string
  ): Promise<PodDownloadResponse> {
    const response = await this.client.get<PodDownloadResponse>(
      `/v1/delivery-tasks/${taskId}/pod/${assetId}/url`
    );
    return response.data;
  }
}

export const api = new ApiClient();
