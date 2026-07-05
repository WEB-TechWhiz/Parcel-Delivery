// services/location-service/src/integrations/google-geocoding.js
const axios = require('axios');

class GoogleGeocoding {
  constructor({ logger }) {
    this.apiKey = process.env.GOOGLE_MAPS_API_KEY;
    this.baseUrl = 'https://maps.googleapis.com/maps/api/geocode/json';
    this.logger = logger;
    this.isAvailable = false;
  }

  async healthCheck() {
    if (!this.apiKey) {
      throw new Error('Google Maps API key not configured');
    }
    this.isAvailable = true;
    return true;
  }

  async geocode(params) {
    try {
      const { address, city, state, postalCode, country } = params;

      let fullAddress = address;
      if (!fullAddress) {
        const parts = [city, state, postalCode, country].filter(Boolean);
        fullAddress = parts.join(', ');
      }

      if (!fullAddress) {
        return {
          success: false,
          error: 'Address is required'
        };
      }

      const url = `${this.baseUrl}?address=${encodeURIComponent(fullAddress)}&key=${this.apiKey}`;
      const response = await axios.get(url);

      if (response.data.status !== 'OK') {
        return {
          success: false,
          error: response.data.status
        };
      }

      const result = response.data.results[0];
      const location = result.geometry.location;

      // Parse address components
      const components = {};
      for (const comp of result.address_components) {
        for (const type of comp.types) {
          components[type] = comp.long_name;
        }
      }

      return {
        success: true,
        location: {
          latitude: location.lat,
          longitude: location.lng,
          formattedAddress: result.formatted_address,
          components,
          confidence: 0.95,
          placeId: result.place_id,
          types: result.types
        }
      };
    } catch (error) {
      this.logger.error('Google geocode failed:', error);
      return {
        success: false,
        error: error.message
      };
    }
  }

  async reverseGeocode(params) {
    try {
      const { latitude, longitude } = params;

      if (!latitude || !longitude) {
        return {
          success: false,
          error: 'Latitude and longitude are required'
        };
      }

      const url = `${this.baseUrl}?latlng=${latitude},${longitude}&key=${this.apiKey}`;
      const response = await axios.get(url);

      if (response.data.status !== 'OK') {
        return {
          success: false,
          error: response.data.status
        };
      }

      const result = response.data.results[0];

      // Parse address components
      const components = {};
      for (const comp of result.address_components) {
        for (const type of comp.types) {
          components[type] = comp.long_name;
        }
      }

      return {
        success: true,
        address: result.formatted_address,
        components,
        placeId: result.place_id,
        types: result.types
      };
    } catch (error) {
      this.logger.error('Google reverse geocode failed:', error);
      return {
        success: false,
        error: error.message
      };
    }
  }
}

module.exports = GoogleGeocoding;