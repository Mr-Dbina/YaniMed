import { Body, Controller, Delete, Get, Inject, Param, ParseUUIDPipe, Patch, ValidationPipe } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../auth/current-user.decorator.js';
import { UpdateSubjectDto } from './dto/update-subject.dto.js';
import { SubjectsService } from './subjects.service.js';

@ApiTags('Subjects')
@Controller('subjects')
export class SubjectsController {
  constructor(@Inject(SubjectsService) private readonly subjects: SubjectsService) {}

  @Get()
  @ApiOperation({ summary: 'List user Subjects in creation order (ID breaks ties)' })
  list(@CurrentUser() user: { id: string }) { return this.subjects.list(user.id); }

  @Get(':subjectId/documents')
  @ApiOperation({ summary: 'List safe document metadata for one Subject' })
  documents(@CurrentUser() user: { id: string }, @Param('subjectId', new ParseUUIDPipe()) id: string) { return this.subjects.documents(id, user.id); }

  @Get(':subjectId')
  @ApiOperation({ summary: 'Read safe Subject metadata' })
  get(@CurrentUser() user: { id: string }, @Param('subjectId', new ParseUUIDPipe()) id: string) { return this.subjects.get(id, user.id); }

  @Patch(':subjectId')
  @ApiOperation({ summary: 'Rename an active Subject' })
  rename(@CurrentUser() user: { id: string }, @Param('subjectId', new ParseUUIDPipe()) id: string,
    @Body(new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true, expectedType: UpdateSubjectDto })) dto: UpdateSubjectDto) {
    return this.subjects.rename(id, dto.name, user.id);
  }

  @Delete(':subjectId')
  @ApiOperation({ summary: 'Delete a Subject' })
  delete(@CurrentUser() user: { id: string }, @Param('subjectId', new ParseUUIDPipe()) id: string) {
    return this.subjects.delete(id, user.id);
  }
}
