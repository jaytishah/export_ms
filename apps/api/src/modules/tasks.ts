import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { and, asc, eq, isNull, sql } from 'drizzle-orm';
import { z } from 'zod';
import { CreateTaskSchema, TASK_SUBJECTS, UpdateTaskSchema, type Person, type Task, type TaskSubject } from '@jahaaz/shared';
import { upsertExpiryClock } from '../core/clocks';
import { can, ctx, db } from '../core/context';
import { badRequest, conflict, forbidden, notFound } from '../core/errors';
import { emit, notify } from '../core/platform';
import { uuidv7 } from '../core/util';
import { membership, task, user } from '../db/schema';
import { TradeService } from './trade';

const SubjectQuery = z.object({ subjectType: z.enum(TASK_SUBJECTS), subjectId: z.uuid() });

/** Tasks on records. Each subject type checks access its own way; today only enquiries carry tasks. */
@Controller('v1')
export class TasksController {
  constructor(private readonly sales: TradeService) {}

  /** Names of active members, for assigning work. No emails or roles. */
  @Get('people')
  async people(): Promise<Person[]> {
    return db().select({ userId: user.id, name: user.name }).from(membership).innerJoin(user, eq(user.id, membership.user_id))
      .where(eq(membership.status, 'active')).orderBy(asc(user.name));
  }

  @Get('tasks')
  async list(@Query() query: unknown): Promise<Task[]> {
    const { subjectType, subjectId } = SubjectQuery.parse(query);
    const title = await this.subject(subjectType, subjectId, false);
    return (await this.rows(and(eq(task.subject_type, subjectType), eq(task.subject_id, subjectId))))
      .map((row) => ({ ...row, subjectTitle: title }));
  }

  /** Open tasks assigned to the signed-in user, soonest due first. */
  @Get('tasks/mine')
  async mine(): Promise<Task[]> {
    const rows = await this.rows(and(eq(task.assignee_id, ctx().userId!), isNull(task.done_at)));
    const titles = new Map<string, string>();
    for (const row of rows) {
      if (titles.has(row.subjectId)) continue;
      try { titles.set(row.subjectId, await this.subject(row.subjectType, row.subjectId, false)); } catch { /* record no longer visible */ }
    }
    return rows.filter((row) => titles.has(row.subjectId)).map((row) => ({ ...row, subjectTitle: titles.get(row.subjectId)! }));
  }

  @Post('tasks')
  async create(@Body() body: unknown) {
    const input = CreateTaskSchema.parse(body);
    const subjectTitle = await this.subject(input.subjectType, input.subjectId, true);
    const c = ctx();
    const assigneeId = input.assigneeId || c.userId!;
    const [member] = await db().select({ id: membership.id }).from(membership)
      .where(and(eq(membership.user_id, assigneeId), eq(membership.status, 'active')));
    if (!member) throw badRequest('Assign the task to an active member of this workspace', { assigneeId: 'Not a member' });
    const id = uuidv7();
    const dueDate = input.dueDate || null;
    await db().insert(task).values({
      id, tenant_id: c.tenantId!, subject_type: input.subjectType, subject_id: input.subjectId, title: input.title,
      assignee_id: assigneeId, due_date: dueDate, created_by: c.userId, updated_by: c.userId,
    });
    await this.clock({ id, title: input.title, assigneeId, dueDate, subjectTitle });
    if (assigneeId !== c.userId) {
      await notify({ userId: assigneeId, kind: 'task.assigned', title: `Task: ${input.title}`, body: subjectTitle, link: link(input.subjectType, input.subjectId) });
    }
    await emit({ type: 'core.task.created', aggregateType: 'core.task', aggregateId: id });
    return { id };
  }

  @Patch('tasks/:taskId')
  async update(@Param('taskId', ParseUUIDPipe) taskId: string, @Body() body: unknown) {
    const { version, done } = UpdateTaskSchema.parse(body);
    const [current] = await db().select().from(task).where(eq(task.id, taskId));
    if (!current) throw notFound('Task');
    const subjectTitle = await this.subject(current.subject_type as TaskSubject, current.subject_id, false);
    const c = ctx();
    if (current.assignee_id !== c.userId && !can('buyers.write')) throw forbidden('Only the assignee or an editor can complete this task');
    if (current.version !== version) throw conflict('This task changed. Reload it before saving.');
    await db().update(task).set({
      done_at: done ? new Date() : null, done_by: done ? c.userId : null, version: version + 1, updated_by: c.userId, updated_at: new Date(),
    }).where(eq(task.id, taskId));
    await this.clock({ id: taskId, title: current.title, assigneeId: current.assignee_id, dueDate: done ? null : current.due_date, subjectTitle });
    return { version: version + 1 };
  }

  private rows(where: ReturnType<typeof and>) {
    return db().select({
      id: task.id, version: task.version, subjectType: sql<TaskSubject>`${task.subject_type}`, subjectId: task.subject_id,
      title: task.title, assigneeId: task.assignee_id, assigneeName: sql<string | null>`${user.name}`, dueDate: task.due_date,
      doneAt: sql<string | null>`${task.done_at}::text`, createdAt: sql<string>`${task.created_at}::text`,
    }).from(task).leftJoin(user, eq(user.id, task.assignee_id)).where(where)
      .orderBy(sql`${task.done_at} is not null`, sql`${task.due_date} asc nulls last`, asc(task.created_at)).limit(200);
  }

  /** Access check for the record a task hangs off; returns its display title. */
  private async subject(type: TaskSubject, id: string, write: boolean): Promise<string> {
    switch (type) {
      case 'sales.opportunity': {
        if (write && !can('buyers.write')) throw forbidden();
        const enquiry = await this.sales.enquiry(id);
        return enquiry.title;
      }
      case 'sales.lead': {
        if (!can('leads.read') || (write && !can('leads.write'))) throw forbidden();
        const [row] = (await db().execute<{ name: string }>(sql`select name from sales.lead where id = ${id}`)).rows;
        if (!row) throw notFound('Lead');
        return `Lead ${row.name}`;
      }
    }
  }

  private clock(t: { id: string; title: string; assigneeId: string | null; dueDate: string | null; subjectTitle: string }) {
    return upsertExpiryClock({
      subjectType: 'core.task', subjectId: t.id, title: `${t.subjectTitle}: ${t.title}`, dueDate: t.dueDate,
      ownerId: t.assigneeId, warnDays: [1], nextAction: t.title,
    });
  }
}

const link = (type: TaskSubject, id: string) => ({ 'sales.opportunity': `/sales/enquiries/${id}`, 'sales.lead': '/leads' })[type];
