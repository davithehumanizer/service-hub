import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Survey } from './entities/survey.entity';
import { SurveyResponse } from './entities/survey-response.entity';
import { CreateSurveyDto } from './dto/create-survey.dto';
import { UpdateSurveyDto } from './dto/update-survey.dto';
import { sweep } from '../retention';

@Injectable()
export class SurveysService {
  constructor(
    @InjectRepository(Survey)
    private readonly surveyRepository: Repository<Survey>,
    @InjectRepository(SurveyResponse)
    private readonly responseRepository: Repository<SurveyResponse>,
  ) {}

  /** An answer is anonymous: answers stored before that lose their account and session. */
  retention(dryRun: boolean) {
    return sweep(
      this.responseRepository.manager,
      {
        linkedSurveyResponses: {
          table: 'survey_response',
          set: '"userId" = NULL, "sessionId" = NULL, "traceId" = NULL',
          where: '"userId" IS NOT NULL OR "sessionId" IS NOT NULL OR "traceId" IS NOT NULL',
        },
      },
      dryRun,
    );
  }

  async create(createSurveyDto: CreateSurveyDto): Promise<Survey> {
    const survey = this.surveyRepository.create(createSurveyDto);
    return this.surveyRepository.save(survey);
  }

  async findAll(): Promise<Survey[]> {
    return this.surveyRepository.find();
  }

  async findOne(id: string): Promise<Survey> {
    const survey = await this.surveyRepository.findOne({ where: { id } });
    if (!survey) {
      throw new NotFoundException(`Survey with ID ${id} not found`);
    }
    return survey;
  }

  async update(id: string, updateSurveyDto: UpdateSurveyDto): Promise<Survey> {
    const survey = await this.findOne(id);
    const updatedSurvey = this.surveyRepository.merge(survey, updateSurveyDto);
    return this.surveyRepository.save(updatedSurvey);
  }

  async remove(id: string): Promise<void> {
    const survey = await this.findOne(id);
    await this.surveyRepository.remove(survey);
  }

  async findByTriggerKey(triggerKey: string): Promise<Survey> {
    return this.surveyRepository.findOne({ where: { triggerKey } });
  }

  /** An answer is anonymous: nothing of who gives it is kept. */
  async saveResponse(triggerKey: string, answers: object) {
    const survey = await this.findByTriggerKey(triggerKey);
    if (!survey) {
      throw new NotFoundException('Survey not found during submission');
    }

    const response = this.responseRepository.create({
      surveyId: survey.id,
      answers,
    });

    // Here we could also log to ElasticSearch explicitly if TypeORM event subscribers aren't enough
    // But for now, saving to DB is primary. The LogsController handles general logs.
    
    return this.responseRepository.save(response);
  }
}
