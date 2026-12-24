import { Controller } from '@nestjs/common';
import { MessagePattern, Payload } from '@nestjs/microservices';
import { SurveysService } from './surveys.service';
import { CreateSurveyDto } from './dto/create-survey.dto';
import { UpdateSurveyDto } from './dto/update-survey.dto';

@Controller()
export class SurveysController {
  constructor(private readonly surveysService: SurveysService) {}

  /** The gateway's daily erasure: counts only, unless `dryRun` is false. */
  @MessagePattern({ cmd: 'retention_purge' })
  async retention(@Payload() data: { dryRun?: boolean }) {
    return this.surveysService.retention(data?.dryRun !== false);
  }

  @MessagePattern({ cmd: 'create_survey' })
  async create(@Payload() createSurveyDto: CreateSurveyDto) {
    return this.surveysService.create(createSurveyDto);
  }

  @MessagePattern({ cmd: 'find_all_surveys' })
  async findAll() {
    return this.surveysService.findAll();
  }

  @MessagePattern({ cmd: 'find_one_survey' })
  async findOne(@Payload() data: { id: string }) {
    return this.surveysService.findOne(data.id);
  }

  @MessagePattern({ cmd: 'update_survey' })
  async update(@Payload() updateSurveyDto: UpdateSurveyDto) {
    return this.surveysService.update(updateSurveyDto.id, updateSurveyDto);
  }

  @MessagePattern({ cmd: 'remove_survey' })
  async remove(@Payload() data: { id: string }) {
    return this.surveysService.remove(data.id);
  }

  @MessagePattern({ cmd: 'get_survey' })
  async getSurvey(@Payload() data: { key: string }) {
    return this.surveysService.findByTriggerKey(data.key);
  }

  @MessagePattern({ cmd: 'submit_response' })
  async submitResponse(@Payload() data: { key: string; answers: object }) {
    return this.surveysService.saveResponse(data.key, data.answers);
  }
}
