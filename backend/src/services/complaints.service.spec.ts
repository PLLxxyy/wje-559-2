import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { BusinessException } from '../middlewares/error-handler.middleware';
import { ComplaintCategory, GridWorkerStatus, Priority, TicketStatus, UserRole } from '../constants/enums';
import { Complaint } from '../models/complaint.entity';
import { ComplaintLog } from '../models/complaint-log.entity';
import { ComplaintComment } from '../models/complaint-comment.entity';
import { GridWorker } from '../models/grid-worker.entity';
import { ComplaintsService } from './complaints.service';
import { RequestUser } from '../types/request-with-user';

describe('ComplaintsService', () => {
  let service: ComplaintsService;
  let complaintsRepo: Repository<Complaint>;
  let logsRepo: Repository<ComplaintLog>;
  let commentsRepo: Repository<ComplaintComment>;
  let gridWorkersRepo: Repository<GridWorker>;

  const mockAdminUser: RequestUser = {
    id: 1,
    username: 'admin',
    role: UserRole.DEPT_ADMIN,
    departmentId: 1,
  };

  const mockComplaint: Complaint = {
    id: 1,
    ticketNo: 'T202401001',
    reporterId: 2,
    category: ComplaintCategory.PROPERTY,
    title: '测试投诉',
    description: '测试描述',
    images: [],
    location: '测试位置',
    priority: Priority.MEDIUM,
    status: TicketStatus.SUBMITTED,
    assignedDeptId: null,
    handlerId: null,
    resolvedAt: null,
    closedAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  const mockWorker1: GridWorker = {
    id: 1,
    userId: 101,
    name: '张三',
    phone: '13800138001',
    gridArea: '阳光社区',
    areaCode: 'GRID001',
    status: GridWorkerStatus.ACTIVE,
    supervisorId: null,
    maxTickets: 5,
    currentTickets: 0,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  const mockWorker2: GridWorker = {
    id: 2,
    userId: 102,
    name: '李四',
    phone: '13800138002',
    gridArea: '阳光社区',
    areaCode: 'GRID001',
    status: GridWorkerStatus.ACTIVE,
    supervisorId: null,
    maxTickets: 5,
    currentTickets: 1,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ComplaintsService,
        {
          provide: getRepositoryToken(Complaint),
          useClass: Repository,
        },
        {
          provide: getRepositoryToken(ComplaintLog),
          useClass: Repository,
        },
        {
          provide: getRepositoryToken(ComplaintComment),
          useClass: Repository,
        },
        {
          provide: getRepositoryToken(GridWorker),
          useClass: Repository,
        },
      ],
    }).compile();

    service = module.get<ComplaintsService>(ComplaintsService);
    complaintsRepo = module.get<Repository<Complaint>>(getRepositoryToken(Complaint));
    logsRepo = module.get<Repository<ComplaintLog>>(getRepositoryToken(ComplaintLog));
    commentsRepo = module.get<Repository<ComplaintComment>>(getRepositoryToken(ComplaintComment));
    gridWorkersRepo = module.get<Repository<GridWorker>>(getRepositoryToken(GridWorker));
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('assign', () => {
    beforeEach(() => {
      jest.clearAllMocks();
      jest.spyOn(logsRepo, 'create').mockReturnValue({} as ComplaintLog);
      jest.spyOn(logsRepo, 'save').mockResolvedValue({} as ComplaintLog);
    });

    it('正常分派：网格员未达上限，直接分派成功', async () => {
      const targetWorker = { ...mockWorker1, maxTickets: 5 };
      const submittedComplaint = { ...mockComplaint, status: TicketStatus.SUBMITTED };
      const savedComplaint = { ...mockComplaint, handlerId: targetWorker.userId, status: TicketStatus.ASSIGNED };

      jest.spyOn(gridWorkersRepo, 'findOne').mockResolvedValue(targetWorker);
      jest.spyOn(complaintsRepo, 'count').mockResolvedValue(3);
      jest.spyOn(complaintsRepo, 'findOne').mockResolvedValue(submittedComplaint);
      const saveSpy = jest.spyOn(complaintsRepo, 'save').mockResolvedValue(savedComplaint);

      const result = await service.assign(mockAdminUser, 1, {
        handlerId: targetWorker.userId,
        assignedDeptId: 1,
      });

      expect(result.handlerId).toBe(targetWorker.userId);
      expect(result.status).toBe(TicketStatus.ASSIGNED);
      expect(saveSpy).toHaveBeenCalled();
    });

    it('自动转派：目标网格员满载，同区域有其他空闲人员，自动转派', async () => {
      const busyWorker = { ...mockWorker1, maxTickets: 5 };
      const freeWorker = { ...mockWorker2, maxTickets: 5 };
      const submittedComplaint = { ...mockComplaint, status: TicketStatus.SUBMITTED };
      const savedComplaint = { ...mockComplaint, handlerId: freeWorker.userId, status: TicketStatus.ASSIGNED };

      jest.spyOn(gridWorkersRepo, 'findOne').mockResolvedValue(busyWorker);
      jest.spyOn(gridWorkersRepo, 'find').mockResolvedValue([busyWorker, freeWorker]);
      jest.spyOn(complaintsRepo, 'count').mockImplementation((options: any) => {
        if (options?.where?.handlerId === busyWorker.userId) {
          return Promise.resolve(5);
        }
        if (options?.where?.handlerId === freeWorker.userId) {
          return Promise.resolve(1);
        }
        return Promise.resolve(0);
      });
      jest.spyOn(complaintsRepo, 'findOne').mockResolvedValue(submittedComplaint);
      const saveSpy = jest.spyOn(complaintsRepo, 'save').mockResolvedValue(savedComplaint);

      const result = await service.assign(mockAdminUser, 1, {
        handlerId: busyWorker.userId,
        assignedDeptId: 1,
      });

      expect(result.handlerId).toBe(freeWorker.userId);
      expect(result.status).toBe(TicketStatus.ASSIGNED);
      expect(saveSpy).toHaveBeenCalled();
    });

    it('满载失败：目标网格员满载，且同区域无其他空闲人员，抛出异常', async () => {
      const busyWorker = { ...mockWorker1, maxTickets: 5 };
      const submittedComplaint = { ...mockComplaint, status: TicketStatus.SUBMITTED };

      jest.spyOn(gridWorkersRepo, 'findOne').mockResolvedValue(busyWorker);
      jest.spyOn(gridWorkersRepo, 'find').mockResolvedValue([busyWorker]);
      jest.spyOn(complaintsRepo, 'count').mockResolvedValue(5);
      jest.spyOn(complaintsRepo, 'findOne').mockResolvedValue(submittedComplaint);

      await expect(
        service.assign(mockAdminUser, 1, {
          handlerId: busyWorker.userId,
          assignedDeptId: 1,
        }),
      ).rejects.toThrow(BusinessException);

      await expect(
        service.assign(mockAdminUser, 1, {
          handlerId: busyWorker.userId,
          assignedDeptId: 1,
        }),
      ).rejects.toMatchObject({
        errorCode: 'GRID_WORKER_OVERLOAD',
      });
    });

    it('满载失败：同区域其他人员也都满载，抛出异常', async () => {
      const busyWorker1 = { ...mockWorker1, maxTickets: 5 };
      const busyWorker2 = { ...mockWorker2, maxTickets: 5 };
      const submittedComplaint = { ...mockComplaint, status: TicketStatus.SUBMITTED };

      jest.spyOn(gridWorkersRepo, 'findOne').mockResolvedValue(busyWorker1);
      jest.spyOn(gridWorkersRepo, 'find').mockResolvedValue([busyWorker1, busyWorker2]);
      jest.spyOn(complaintsRepo, 'count').mockResolvedValue(5);
      jest.spyOn(complaintsRepo, 'findOne').mockResolvedValue(submittedComplaint);

      await expect(
        service.assign(mockAdminUser, 1, {
          handlerId: busyWorker1.userId,
          assignedDeptId: 1,
        }),
      ).rejects.toThrow(BusinessException);

      await expect(
        service.assign(mockAdminUser, 1, {
          handlerId: busyWorker1.userId,
          assignedDeptId: 1,
        }),
      ).rejects.toMatchObject({
        errorCode: 'GRID_WORKER_OVERLOAD',
      });
    });

    it('非网格员分派：handlerId 不是网格员，直接分派', async () => {
      const submittedComplaint = { ...mockComplaint, status: TicketStatus.SUBMITTED };
      const savedComplaint = { ...mockComplaint, handlerId: 999, status: TicketStatus.ASSIGNED };

      jest.spyOn(gridWorkersRepo, 'findOne').mockResolvedValue(null);
      jest.spyOn(complaintsRepo, 'findOne').mockResolvedValue(submittedComplaint);
      const saveSpy = jest.spyOn(complaintsRepo, 'save').mockResolvedValue(savedComplaint);

      const result = await service.assign(mockAdminUser, 1, {
        handlerId: 999,
        assignedDeptId: 1,
      });

      expect(result.handlerId).toBe(999);
      expect(saveSpy).toHaveBeenCalled();
    });
  });
});
