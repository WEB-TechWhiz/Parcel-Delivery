// services/auth-service/src/controllers/auth.controller.js
const bcrypt = require('bcrypt');
const { v4: uuidv4 } = require('uuid');
const jwt = require('jsonwebtoken');
const { PIIMasker } = require('../../../../shared');

class AuthController {
  constructor({ userRepository, roleRepository, auditRepository }) {
    this.userRepository = userRepository;
    this.roleRepository = roleRepository;
    this.auditRepository = auditRepository;
    this.jwtSecret = process.env.JWT_SECRET || 'your-secret-key';
    this.jwtExpiresIn = process.env.JWT_EXPIRES_IN || '7d';
    this.refreshSecret = process.env.REFRESH_TOKEN_SECRET || 'refresh-secret';
    this.piiMasker = PIIMasker;
  }

  /**
   * Login user
   */
  async login(req, res) {
    try {
      const { email, password } = req.body;

      if (!email || !password) {
        return res.status(400).json({
          success: false,
          error: 'Email and password are required'
        });
      }

      // Find user
      const user = await this.userRepository.findByEmail(email);
      if (!user) {
        return res.status(401).json({
          success: false,
          error: 'Invalid credentials'
        });
      }

      // Check if user is active
      if (!user.is_active) {
        return res.status(403).json({
          success: false,
          error: 'Account is deactivated'
        });
      }

      // Verify password
      const isValidPassword = await bcrypt.compare(password, user.password_hash);
      if (!isValidPassword) {
        await this.auditRepository.create({
          userId: user.user_id,
          action: 'LOGIN_FAILED',
          details: { reason: 'Invalid password' }
        });
        return res.status(401).json({
          success: false,
          error: 'Invalid credentials'
        });
      }

      // Generate tokens
      const accessToken = this.generateAccessToken(user);
      const refreshToken = this.generateRefreshToken(user);

      // Save refresh token
      const expiresAt = new Date();
      expiresAt.setDate(expiresAt.getDate() + 30);
      await this.userRepository.updateRefreshToken(
        user.user_id,
        refreshToken,
        expiresAt
      );

      // Update last login
      await this.userRepository.updateLastLogin(user.user_id);

      // Audit log
      await this.auditRepository.create({
        userId: user.user_id,
        action: 'LOGIN_SUCCESS',
        details: { ip: req.ip, userAgent: req.headers['user-agent'] }
      });

      // Mask PII from response
      const maskedUser = this.piiMasker.maskData(
        user,
        'self',
        user.user_id,
        user.user_id
      );

      res.json({
        success: true,
        data: {
          user: maskedUser,
          accessToken,
          refreshToken,
          expiresIn: this.jwtExpiresIn
        }
      });
    } catch (error) {
      console.error('Login error:', error);
      res.status(500).json({
        success: false,
        error: 'Login failed'
      });
    }
  }

  /**
   * Register new user
   */
  async register(req, res) {
    try {
      const {
        email,
        password,
        fullName,
        phone,
        role = 'CUSTOMER',
        warehouseId,
        driverId
      } = req.body;

      // Validate required fields
      if (!email || !password || !fullName || !phone) {
        return res.status(400).json({
          success: false,
          error: 'Email, password, full name, and phone are required'
        });
      }

      // Check if user exists
      const existingUser = await this.userRepository.findByEmail(email);
      if (existingUser) {
        return res.status(409).json({
          success: false,
          error: 'User with this email already exists'
        });
      }

      // Validate role
      const validRoles = ['CUSTOMER', 'DRIVER', 'WAREHOUSE_STAFF', 'WAREHOUSE_MANAGER', 'SUPPORT', 'FINANCE'];
      if (role && !validRoles.includes(role)) {
        return res.status(400).json({
          success: false,
          error: `Invalid role. Allowed: ${validRoles.join(', ')}`
        });
      }

      // Hash password
      const saltRounds = 12;
      const passwordHash = await bcrypt.hash(password, saltRounds);

      // Create user
      const userData = {
        user_id: uuidv4(),
        email,
        password_hash: passwordHash,
        full_name: fullName,
        phone,
        role: role || 'CUSTOMER',
        warehouse_id: warehouseId || null,
        driver_id: driverId || null,
        is_active: true,
        created_at: new Date(),
        updated_at: new Date()
      };

      const user = await this.userRepository.create(userData);

      // Audit log
      await this.auditRepository.create({
        userId: user.user_id,
        action: 'REGISTER_SUCCESS',
        details: { role: user.role }
      });

      // Generate tokens
      const accessToken = this.generateAccessToken(user);
      const refreshToken = this.generateRefreshToken(user);

      // Save refresh token
      const expiresAt = new Date();
      expiresAt.setDate(expiresAt.getDate() + 30);
      await this.userRepository.updateRefreshToken(
        user.user_id,
        refreshToken,
        expiresAt
      );

      // Mask PII from response
      const maskedUser = this.piiMasker.maskData(
        user,
        'self',
        user.user_id,
        user.user_id
      );

      res.status(201).json({
        success: true,
        data: {
          user: maskedUser,
          accessToken,
          refreshToken,
          expiresIn: this.jwtExpiresIn
        }
      });
    } catch (error) {
      console.error('Register error:', error);
      res.status(500).json({
        success: false,
        error: 'Registration failed'
      });
    }
  }

  /**
   * Refresh access token
   */
  async refresh(req, res) {
    try {
      const { refreshToken } = req.body;

      if (!refreshToken) {
        return res.status(400).json({
          success: false,
          error: 'Refresh token is required'
        });
      }

      // Verify refresh token
      let decoded;
      try {
        decoded = jwt.verify(refreshToken, this.refreshSecret);
      } catch (error) {
        return res.status(401).json({
          success: false,
          error: 'Invalid refresh token'
        });
      }

      // Find user with refresh token
      const user = await this.userRepository.findByRefreshToken(refreshToken);
      if (!user) {
        return res.status(401).json({
          success: false,
          error: 'Invalid refresh token'
        });
      }

      // Check if refresh token is expired
      if (user.refresh_token_expires_at < new Date()) {
        return res.status(401).json({
          success: false,
          error: 'Refresh token expired'
        });
      }

      // Generate new tokens
      const newAccessToken = this.generateAccessToken(user);
      const newRefreshToken = this.generateRefreshToken(user);

      // Update refresh token
      const expiresAt = new Date();
      expiresAt.setDate(expiresAt.getDate() + 30);
      await this.userRepository.updateRefreshToken(
        user.user_id,
        newRefreshToken,
        expiresAt
      );

      res.json({
        success: true,
        data: {
          accessToken: newAccessToken,
          refreshToken: newRefreshToken,
          expiresIn: this.jwtExpiresIn
        }
      });
    } catch (error) {
      console.error('Refresh error:', error);
      res.status(500).json({
        success: false,
        error: 'Refresh failed'
      });
    }
  }

  /**
   * Logout user
   */
  async logout(req, res) {
    try {
      const { refreshToken } = req.body;

      if (refreshToken) {
        // Invalidate refresh token
        await this.userRepository.updateRefreshToken(null, null, null);
      }

      // Audit log
      if (req.user) {
        await this.auditRepository.create({
          userId: req.user.userId,
          action: 'LOGOUT',
          details: { ip: req.ip }
        });
      }

      res.json({
        success: true,
        message: 'Logged out successfully'
      });
    } catch (error) {
      console.error('Logout error:', error);
      res.status(500).json({
        success: false,
        error: 'Logout failed'
      });
    }
  }

  /**
   * Verify token
   */
  async verify(req, res) {
    try {
      const token = req.headers.authorization?.split(' ')[1];

      if (!token) {
        return res.status(401).json({
          success: false,
          error: 'Token is required'
        });
      }

      const decoded = jwt.verify(token, this.jwtSecret);

      // Get user
      const user = await this.userRepository.findById(decoded.userId);
      if (!user || !user.is_active) {
        return res.status(401).json({
          success: false,
          error: 'User not found or inactive'
        });
      }

      res.json({
        success: true,
        data: {
          userId: user.user_id,
          role: user.role,
          valid: true
        }
      });
    } catch (error) {
      res.status(401).json({
        success: false,
        error: 'Invalid token',
        valid: false
      });
    }
  }

  /**
   * Forgot password
   */
  async forgotPassword(req, res) {
    try {
      const { email } = req.body;

      if (!email) {
        return res.status(400).json({
          success: false,
          error: 'Email is required'
        });
      }

      const user = await this.userRepository.findByEmail(email);
      if (!user) {
        // Don't reveal if user exists or not
        return res.json({
          success: true,
          message: 'If an account exists, a reset link will be sent'
        });
      }

      // Generate reset token
      const resetToken = uuidv4();
      const resetExpires = new Date();
      resetExpires.setHours(resetExpires.getHours() + 1);

      // Save reset token
      await this.userRepository.update(user.user_id, {
        reset_token: resetToken,
        reset_token_expires_at: resetExpires
      });

      // In production, send email with reset link
      // For now, just log it
      console.log(`Reset token for ${email}: ${resetToken}`);

      res.json({
        success: true,
        message: 'If an account exists, a reset link will be sent'
      });
    } catch (error) {
      console.error('Forgot password error:', error);
      res.status(500).json({
        success: false,
        error: 'Failed to process request'
      });
    }
  }

  /**
   * Reset password
   */
  async resetPassword(req, res) {
    try {
      const { token, newPassword } = req.body;

      if (!token || !newPassword) {
        return res.status(400).json({
          success: false,
          error: 'Token and new password are required'
        });
      }

      // Find user with reset token
      const user = await this.userRepository.findByField('reset_token', token);
      if (!user) {
        return res.status(400).json({
          success: false,
          error: 'Invalid reset token'
        });
      }

      // Check if token expired
      if (user.reset_token_expires_at < new Date()) {
        return res.status(400).json({
          success: false,
          error: 'Reset token expired'
        });
      }

      // Hash new password
      const saltRounds = 12;
      const passwordHash = await bcrypt.hash(newPassword, saltRounds);

      // Update password and clear reset token
      await this.userRepository.update(user.user_id, {
        password_hash: passwordHash,
        reset_token: null,
        reset_token_expires_at: null
      });

      res.json({
        success: true,
        message: 'Password reset successfully'
      });
    } catch (error) {
      console.error('Reset password error:', error);
      res.status(500).json({
        success: false,
        error: 'Failed to reset password'
      });
    }
  }

  /**
   * Generate access token
   */
  generateAccessToken(user) {
    const payload = {
      userId: user.user_id,
      email: user.email,
      role: user.role,
      warehouseId: user.warehouse_id,
      driverId: user.driver_id
    };

    return jwt.sign(payload, this.jwtSecret, {
      expiresIn: this.jwtExpiresIn
    });
  }

  /**
   * Generate refresh token
   */
  generateRefreshToken(user) {
    return jwt.sign(
      { userId: user.user_id },
      this.refreshSecret,
      { expiresIn: '30d' }
    );
  }
}

module.exports = AuthController;