// services/delivery-service/src/services/pod.service.js
const { Logger } = require('../../../../shared');

class PODService {
  constructor({ podRepository, deliveryTaskRepository, podStorage, db }) {
    this.podRepository = podRepository;
    this.deliveryTaskRepository = deliveryTaskRepository;
    this.podStorage = podStorage;
    this.db = db;
    this.logger = new Logger('pod-service');
  }

  /**
   * Upload POD
   */
  async uploadPOD(params) {
    try {
      const {
        taskId,
        fileBuffer,
        filename,
        signatureBuffer,
        recipientName,
        driverId,
        userId
      } = params;

      // Get delivery task
      const task = await this.deliveryTaskRepository.findById(taskId);
      if (!task) {
        throw new Error('Delivery task not found');
      }

      // Check if task is in progress
      if (task.status !== 'IN_PROGRESS') {
        throw new Error('Task must be in progress to upload POD');
      }

      // Check if driver is assigned
      if (task.driver_id !== driverId) {
        throw new Error('Driver not assigned to this task');
      }

      // Upload photo to secure storage
      const photoResult = await this.podStorage.uploadPOD({
        fileBuffer,
        filename,
        orderId: task.order_id,
        attemptNumber: 1,
        driverId,
        userId,
        metadata: {
          taskId,
          recipientName
        }
      });

      // Upload signature if provided
      let signatureUrl = null;
      if (signatureBuffer) {
        const signResult = await this.podStorage.uploadPOD({
          fileBuffer: signatureBuffer,
          filename: `signature_${task.order_id}.png`,
          orderId: task.order_id,
          attemptNumber: 1,
          driverId,
          userId,
          metadata: {
            taskId,
            type: 'signature'
          }
        });
        signatureUrl = signResult.url;
      }

      // Save POD record
      const podData = {
        pod_id: require('uuid').v4(),
        delivery_task_id: taskId,
        order_id: task.order_id,
        photo_url: photoResult.url,
        photo_secure_name: photoResult.secureName,
        signature_url: signatureUrl,
        recipient_name: recipientName || task.recipient_name_pod,
        uploaded_at: new Date(),
        created_at: new Date(),
        updated_at: new Date()
      };

      const pod = await this.podRepository.create(podData);

      // Update task with POD
      await this.deliveryTaskRepository.update(taskId, {
        pod_image_url: photoResult.url,
        pod_signature_url: signatureUrl,
        recipient_name_pod: recipientName || task.recipient_name_pod,
        pod_captured_at: new Date(),
        status: 'COMPLETED',
        completed_at: new Date()
      });

      // Update order status
      await this.db.query(`
        UPDATE "order"
        SET status = 'DELIVERED', updated_at = NOW()
        WHERE order_id = $1
      `, [task.order_id]);

      return {
        success: true,
        pod,
        photoUrl: photoResult.url,
        signatureUrl
      };
    } catch (error) {
      this.logger.error('POD upload failed:', error);
      throw error;
    }
  }

  /**
   * Get POD
   */
  async getPOD(taskId, userId) {
    try {
      // Get delivery task
      const task = await this.deliveryTaskRepository.findById(taskId);
      if (!task) {
        throw new Error('Delivery task not found');
      }

      // Get POD
      const pod = await this.podRepository.findByTaskId(taskId);
      if (!pod) {
        throw new Error('POD not found for this task');
      }

      // Generate signed URL for photo
      const photoUrl = await this.podStorage.generateSignedUrl(
        `pod/${task.order_id}/${pod.photo_secure_name}`,
        3600
      );

      return {
        success: true,
        data: {
          pod,
          photoUrl,
          signatureUrl: pod.signature_url
        }
      };
    } catch (error) {
      this.logger.error('Get POD failed:', error);
      throw error;
    }
  }

  /**
   * Delete POD
   */
  async deletePOD(taskId, userId) {
    try {
      const pod = await this.podRepository.findByTaskId(taskId);
      if (!pod) {
        throw new Error('POD not found');
      }

      // Delete from storage
      await this.podStorage.deletePOD(
        pod.order_id,
        pod.photo_secure_name,
        userId
      );

      // Delete record
      await this.podRepository.delete(pod.pod_id);

      // Update task
      await this.deliveryTaskRepository.update(taskId, {
        pod_image_url: null,
        pod_signature_url: null,
        pod_captured_at: null,
        recipient_name_pod: null
      });

      return {
        success: true,
        message: 'POD deleted successfully'
      };
    } catch (error) {
      this.logger.error('Delete POD failed:', error);
      throw error;
    }
  }
}

module.exports = PODService;