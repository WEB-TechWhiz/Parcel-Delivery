// services/location-service/src/services/geocode.service.js
const { Logger } = require('../../../../shared');

class GeocodeService {
  constructor({ geocodeRepository, geocoders, db }) {
    this.geocodeRepository = geocodeRepository;
    this.geocoders = geocoders;
    this.db = db;
    this.logger = new Logger('geocode-service');
    this.cacheTTL = 30 * 24 * 60 * 60; // 30 days
    this.primaryGeocoder = 'google';
    this.fallbackGeocoder = 'osm';
  }

  async initialize() {
    // Check which geocoders are available
    const availableGeocoders = [];
    for (const [name, geocoder] of Object.entries(this.geocoders)) {
      try {
        await geocoder.healthCheck();
        availableGeocoders.push(name);
        this.logger.info(`Geocoder ${name} is available`);
      } catch (error) {
        this.logger.warn(`Geocoder ${name} is not available:`, error.message);
      }
    }

    // Set primary geocoder
    if (availableGeocoders.includes('google')) {
      this.primaryGeocoder = 'google';
    } else if (availableGeocoders.includes('osm')) {
      this.primaryGeocoder = 'osm';
    }

    this.logger.info(`Primary geocoder: ${this.primaryGeocoder}`);
  }

  /**
   * Geocode an address
   * @param {Object} params - Geocoding parameters
   * @param {string} params.address - Full address
   * @param {string} params.city - City
   * @param {string} params.state - State
   * @param {string} params.postalCode - Postal code
   * @param {string} params.country - Country
   * @returns {Object} { success, location, error }
   */
  async geocodeAddress(params) {
    try {
      const { address, city, state, postalCode, country = 'ID' } = params;

      // Build full address string
      const fullAddress = address || `${city || ''} ${state || ''} ${postalCode || ''}`.trim();
      
      if (!fullAddress) {
        return {
          success: false,
          error: 'Address is required'
        };
      }

      // Check cache first
      const cacheKey = this.getCacheKey(fullAddress);
      const cached = await this.geocodeRepository.findByCacheKey(cacheKey);
      
      if (cached) {
        this.logger.info('Geocode cache hit', { address: fullAddress });
        return {
          success: true,
          location: {
            latitude: cached.latitude,
            longitude: cached.longitude,
            formattedAddress: cached.formatted_address,
            components: cached.components,
            confidence: cached.confidence
          },
          cached: true
        };
      }

      // Try primary geocoder
      let result;
      try {
        result = await this.geocoders[this.primaryGeocoder].geocode({
          address: fullAddress,
          city,
          state,
          postalCode,
          country
        });
      } catch (error) {
        this.logger.warn(`Primary geocoder failed, trying fallback:`, error.message);
        // Try fallback geocoder
        try {
          result = await this.geocoders[this.fallbackGeocoder].geocode({
            address: fullAddress,
            city,
            state,
            postalCode,
            country
          });
        } catch (fallbackError) {
          this.logger.error('All geocoders failed:', fallbackError);
          return {
            success: false,
            error: 'Geocoding failed'
          };
        }
      }

      if (!result || !result.success) {
        return {
          success: false,
          error: result?.error || 'Geocoding failed'
        };
      }

      // Cache result
      await this.geocodeRepository.create({
        address: fullAddress,
        cache_key: cacheKey,
        latitude: result.location.latitude,
        longitude: result.location.longitude,
        formatted_address: result.location.formattedAddress || fullAddress,
        components: result.location.components || {},
        confidence: result.location.confidence || 0.9,
        geocoder_used: this.primaryGeocoder,
        expires_at: new Date(Date.now() + this.cacheTTL * 1000),
        created_at: new Date()
      });

      return {
        success: true,
        location: result.location,
        cached: false,
        geocoder: this.primaryGeocoder
      };
    } catch (error) {
      this.logger.error('Geocode address failed:', error);
      return {
        success: false,
        error: error.message
      };
    }
  }

  /**
   * Reverse geocode coordinates
   * @param {Object} params - Reverse geocoding parameters
   * @param {number} params.latitude - Latitude
   * @param {number} params.longitude - Longitude
   * @returns {Object} { success, address, error }
   */
  async reverseGeocode(params) {
    try {
      const { latitude, longitude } = params;

      if (!latitude || !longitude) {
        return {
          success: false,
          error: 'Latitude and longitude are required'
        };
      }

      // Check cache
      const cacheKey = `reverse_${latitude}_${longitude}`;
      const cached = await this.geocodeRepository.findByCacheKey(cacheKey);
      
      if (cached) {
        return {
          success: true,
          address: cached.formatted_address,
          components: cached.components,
          cached: true
        };
      }

      // Try primary geocoder
      let result;
      try {
        result = await this.geocoders[this.primaryGeocoder].reverseGeocode({
          latitude,
          longitude
        });
      } catch (error) {
        try {
          result = await this.geocoders[this.fallbackGeocoder].reverseGeocode({
            latitude,
            longitude
          });
        } catch (fallbackError) {
          this.logger.error('Reverse geocode failed:', fallbackError);
          return {
            success: false,
            error: 'Reverse geocoding failed'
          };
        }
      }

      if (!result || !result.success) {
        return {
          success: false,
          error: result?.error || 'Reverse geocoding failed'
        };
      }

      // Cache result
      await this.geocodeRepository.create({
        address: result.address,
        cache_key: cacheKey,
        latitude: latitude,
        longitude: longitude,
        formatted_address: result.address,
        components: result.components || {},
        confidence: 0.9,
        geocoder_used: this.primaryGeocoder,
        expires_at: new Date(Date.now() + this.cacheTTL * 1000),
        created_at: new Date()
      });

      return {
        success: true,
        address: result.address,
        components: result.components,
        cached: false
      };
    } catch (error) {
      this.logger.error('Reverse geocode failed:', error);
      return {
        success: false,
        error: error.message
      };
    }
  }

  /**
   * Get cache key for address
   */
  getCacheKey(address) {
    return `geocode_${address.toLowerCase().replace(/[^a-z0-9]/g, '_')}`;
  }

  /**
   * Batch geocode addresses
   */
  async batchGeocode(addresses) {
    const results = [];
    for (const address of addresses) {
      const result = await this.geocodeAddress(address);
      results.push(result);
    }
    return results;
  }
}

module.exports = GeocodeService;