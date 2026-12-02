FROM foru-team-hub:wa-actions-tests-20261201
WORKDIR /verify
COPY . .
RUN npm run db:generate -w @foru/api
CMD ["npm","test"]
