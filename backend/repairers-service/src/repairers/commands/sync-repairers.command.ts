import { Command } from 'nestjs-command';
import { Injectable, Inject } from '@nestjs/common';
import { IRepairersService } from '../interfaces/repairers-service.interface';
import { RepairerSearchService } from '../../search/repairer-search.service';

@Injectable()
export class SyncRepairersCommand {
  constructor(
    @Inject('IRepairersService')
    private readonly repairersService: IRepairersService,
    private readonly repairerSearchService: RepairerSearchService,
  ) {}

  @Command({
    command: 'search:sync-repairers',
    describe: 'Write every published repairer to the search index, then remove the others',
  })
  async sync() {
    const started = new Date();
    console.log('Starting repairers sync to Elasticsearch...');
    const repairers = await this.repairersService.findAll();
    console.log(`Found ${repairers.length} repairers to sync.`);

    let count = 0;
    let refused = 0;
    for (const repairer of repairers) {
      if (!(await this.repairerSearchService.indexRepairer(repairer))) refused++;
      count++;
      if (count % 10 === 0) {
        console.log(`Synced ${count}/${repairers.length} repairers...`);
      }
    }

    // Not after a refusal: the refused document keeps its former date.
    if (refused) {
      console.log(`${refused} refused: nothing removed from the index.`);
    } else {
      const removed = await this.repairerSearchService.removeUnseen(started);
      console.log(`Removed from the index: ${removed}`);
    }
    console.log('Repairers sync completed!');
  }
}
