// services/integration-service/src/services/rate-shopping.service.js
const { v4: uuidv4 } = require('uuid');
const { Logger } = require('../../../../shared');

class RateShoppingService {
  constructor({ carrierRepository, carriers, rateRepository, db }) {
    this.carrierRepository = carrierRepository;
    this.carriers = carriers;
    this.rateRepository = rateRepository;
    this.db = db;
    this.logger = new Logger('rate-shopping');
  }

  /**
   * Shop rates across all carriers
   * @param {Object} params - Rate shopping parameters
   * @param {Object} params.shipment - Shipment details
   * @param {string} params.shipment.origin - Origin address
   * @param {string} params.shipment.destination - Destination address
   * @param {Array} params.shipment.parcels - Parcel details
   * @param {string} params.shipment.serviceType - Service type
   * @param {Array} params.carriers - Specific carriers to shop (optional)
   * @returns {Object} { success, rates, error }
   */
  async shopRates(params) {
    try {
      const { shipment, carriers: carrierCodes = [] } = params;

      if (!shipment || !shipment.origin || !shipment.destination) {
        return {
          success: false,
          error: 'Shipment origin and destination are required'
        };
      }

      // Get carriers to shop
      let carriersToShop = [];
      if (carrierCodes.length > 0) {
        carriersToShop = await this.carrierRepository.findByCodes(carrierCodes);
      } else {
        carriersToShop = await this.carrierRepository.findAll({
          is_active: true,
          is_enabled: true
        });
      }

      if (carriersToShop.length === 0) {
        return {
          success: false,
          error: 'No active carriers available'
        };
      }

      const rates = [];

      // Get rates from each carrier
      for (const carrier of carriersToShop) {
        try {
          const carrierIntegration = this.carriers[carrier.code.toLowerCase()];
          if (!carrierIntegration) {
            this.logger.warn(`Carrier integration not found: ${carrier.code}`);
            continue;
          }

          const result = await carrierIntegration.getRates({
            origin: shipment.origin,
            destination: shipment.destination,
            parcels: shipment.parcels || [],
            serviceType: shipment.serviceType || 'STANDARD',
            options: shipment.options || {}
          });

          if (result.success && result.rates) {
            // Save rates to database
            for (const rate of result.rates) {
              const rateData = {
                rate_id: uuidv4(),
                carrier_id: carrier.carrier_id,
                carrier_code: carrier.code,
                service_type: rate.serviceType || 'STANDARD',
                service_name: rate.serviceName || rate.serviceType,
                base_amount: rate.baseAmount || 0,
                total_amount: rate.totalAmount || rate.baseAmount || 0,
                currency: rate.currency || 'IDR',
                estimated_days: rate.estimatedDays || 3,
                guaranteed_delivery: rate.guaranteedDelivery || null,
                delivery_date: rate.deliveryDate || null,
                is_guaranteed: rate.isGuaranteed || false,
                metadata: rate.metadata || {},
                created_at: new Date(),
                updated_at: new Date()
              };

              const savedRate = await this.rateRepository.create(rateData);
              rates.push({
                ...savedRate,
                carrier_name: carrier.name,
                carrier_logo: carrier.logo_url
              });
            }
          }
        } catch (error) {
          this.logger.error(`Rate shop failed for ${carrier.code}:`, error);
          // Continue with other carriers
        }
      }

      // Sort rates by total amount
      rates.sort((a, b) => a.total_amount - b.total_amount);

      return {
        success: true,
        rates,
        count: rates.length,
        summary: {
          cheapest: rates.length > 0 ? {
            carrier: rates[0].carrier_name,
            amount: rates[0].total_amount,
            currency: rates[0].currency,
            service: rates[0].service_name
          } : null,
          fastest: rates.length > 0 ? {
            carrier: rates.reduce((a, b) => a.estimated_days < b.estimated_days ? a : b).carrier_name,
            days: rates.reduce((a, b) => a.estimated_days < b.estimated_days ? a : b).estimated_days,
            carrier: rates.reduce((a, b) => a.estimated_days < b.estimated_days ? a : b).carrier_code
          } : null
        }
      };
    } catch (error) {
      this.logger.error('Rate shopping failed:', error);
      return {
        success: false,
        error: error.message
      };
    }
  }

  /**
   * Get best rate for shipment
   */
  async getBestRate(shipment, criteria = 'price') {
    const result = await this.shopRates({ shipment });
    
    if (!result.success || result.rates.length === 0) {
      return {
        success: false,
        error: 'No rates available'
      };
    }

    let bestRate;
    if (criteria === 'price') {
      bestRate = result.rates.reduce((a, b) => a.total_amount < b.total_amount ? a : b);
    } else if (criteria === 'time') {
      bestRate = result.rates.reduce((a, b) => a.estimated_days < b.estimated_days ? a : b);
    } else if (criteria === 'balanced') {
      // Find balance between price and time
      const priceSorted = [...result.rates].sort((a, b) => a.total_amount - b.total_amount);
      const timeSorted = [...result.rates].sort((a, b) => a.estimated_days - b.estimated_days);
      
      // Get top 3 from each
      const topPrice = priceSorted.slice(0, 3);
      const topTime = timeSorted.slice(0, 3);
      
      // Find intersection or best match
      const intersection = topPrice.filter(r => topTime.some(t => t.rate_id === r.rate_id));
      bestRate = intersection.length > 0 ? intersection[0] : topPrice[0];
    }

    return {
      success: true,
      rate: bestRate,
      allRates: result.rates
    };
  }

  /**
   * Compare rates between carriers
   */
  async compareRates(params) {
    const result = await this.shopRates(params);
    
    if (!result.success) {
      return result;
    }

    const comparison = {
      carriers: [],
      priceRange: {
        min: Infinity,
        max: 0,
        avg: 0
      },
      timeRange: {
        min: Infinity,
        max: 0,
        avg: 0
      },
      recommendations: []
    };

    let totalPrice = 0;
    let totalTime = 0;

    for (const rate of result.rates) {
      const carrier = {
        code: rate.carrier_code,
        name: rate.carrier_name,
        service: rate.service_name,
        price: rate.total_amount,
        days: rate.estimated_days,
        guaranteed: rate.is_guaranteed,
        deliveryDate: rate.delivery_date
      };
      comparison.carriers.push(carrier);

      if (rate.total_amount < comparison.priceRange.min) {
        comparison.priceRange.min = rate.total_amount;
      }
      if (rate.total_amount > comparison.priceRange.max) {
        comparison.priceRange.max = rate.total_amount;
      }
      totalPrice += rate.total_amount;

      if (rate.estimated_days < comparison.timeRange.min) {
        comparison.timeRange.min = rate.estimated_days;
      }
      if (rate.estimated_days > comparison.timeRange.max) {
        comparison.timeRange.max = rate.estimated_days;
      }
      totalTime += rate.estimated_days;
    }

    comparison.priceRange.avg = totalPrice / result.rates.length;
    comparison.timeRange.avg = totalTime / result.rates.length;

    // Generate recommendations
    if (result.rates.length > 0) {
      // Best price
      const cheapest = result.rates.reduce((a, b) => a.total_amount < b.total_amount ? a : b);
      comparison.recommendations.push({
        type: 'BEST_PRICE',
        carrier: cheapest.carrier_code,
        price: cheapest.total_amount,
        days: cheapest.estimated_days,
        description: `Cheapest option at ${cheapest.total_amount} ${cheapest.currency}`
      });

      // Fastest
      const fastest = result.rates.reduce((a, b) => a.estimated_days < b.estimated_days ? a : b);
      comparison.recommendations.push({
        type: 'FASTEST',
        carrier: fastest.carrier_code,
        price: fastest.total_amount,
        days: fastest.estimated_days,
        description: `Fastest option in ${fastest.estimated_days} days`
      });

      // Best value (price + time)
      const valueScore = result.rates.map(r => ({
        ...r,
        score: (r.total_amount / comparison.priceRange.min) + (r.estimated_days / comparison.timeRange.min)
      }));
      const bestValue = valueScore.reduce((a, b) => a.score < b.score ? a : b);
      comparison.recommendations.push({
        type: 'BEST_VALUE',
        carrier: bestValue.carrier_code,
        price: bestValue.total_amount,
        days: bestValue.estimated_days,
        description: `Best balance of price and speed`
      });
    }

    comparison.count = result.rates.length;

    return {
      success: true,
      comparison
    };
  }
}

module.exports = RateShoppingService;